package backend

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

func repoError(message string) error { return errors.New(message) }

func gitExecMissing(err error) bool {
	var execErr *exec.Error
	return errors.As(err, &execErr)
}

// Repository-level Git operations used by the source control panel. These
// mirror panda-live's semantics but run through the Wails Go bridge. All
// commands are fixed-argument exec with no shell; user-supplied refs/paths are
// validated before reaching Git.

const (
	gitStatusTimeout  = 15 * time.Second
	gitCommitTimeout  = 60 * time.Second
	gitNetworkTimeout = 120 * time.Second
)

var repoRefPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/~^@{}-]{0,119}$`)

// GitChange is one working-tree entry in the repository status.
type GitChange struct {
	Path          string `json:"path"`
	OrigPath      string `json:"origPath,omitempty"`
	Kind          string `json:"kind"`
	Staged        bool   `json:"staged"`
	Unstaged      bool   `json:"unstaged"`
	Untracked     bool   `json:"untracked"`
	Conflicted    bool   `json:"conflicted"`
	IndexStatus   string `json:"indexStatus"`
	WorktreeStatus string `json:"worktreeStatus"`
}

// GitRemote is a configured remote; URL is the fetch address.
type GitRemote struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

// GitSnapshot is the full repository state shown in the source control panel.
type GitSnapshot struct {
	InRepo   bool        `json:"inRepo"`
	Root     string      `json:"root"`
	Branch   string      `json:"branch"`
	Detached bool        `json:"detached"`
	Upstream string      `json:"upstream"`
	Ahead    int         `json:"ahead"`
	Behind   int         `json:"behind"`
	Remotes  []GitRemote `json:"remotes"`
	Operation string    `json:"operation"`
	Changes  []GitChange `json:"changes"`
}

// GitRepoCommit is one entry in the repository commit history.
type GitRepoCommit struct {
	Hash      string `json:"hash"`
	ShortHash string `json:"shortHash"`
	Subject   string `json:"subject"`
	Author    string `json:"author"`
	Date      string `json:"date"`
	Body      string `json:"body,omitempty"`
}

// GitCommitDetail is a single commit with its full message and changed files.
type GitCommitDetail struct {
	Hash       string   `json:"hash"`
	ShortHash  string   `json:"shortHash"`
	Subject    string   `json:"subject"`
	Author     string   `json:"author"`
	Date       string   `json:"date"`
	Body       string   `json:"body"`
	RawMessage string   `json:"rawMessage"`
	Files      []string `json:"files"`
}

func emptyGitSnapshot() GitSnapshot {
	return GitSnapshot{Remotes: []GitRemote{}, Changes: []GitChange{}}
}

// runGitRepo executes a Git command with an explicit timeout and optional
// stdin input. It shares error-code semantics with runGit but is separate so
// the diff-side helpers stay untouched.
func runGitRepo(dir string, timeout time.Duration, input string, hasInput bool, args ...string) (string, error) {
	settings := loadGitSettings()
	command := parseGitCommand(settings.Command)
	all := append(append([]string{}, command.prefix...), args...)

	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, command.name, all...)
	hideGitConsole(cmd)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(),
		"GIT_TERMINAL_PROMPT=0",
		"GIT_EDITOR=true",
		"GIT_MERGE_AUTOEDIT=no",
		"GIT_PAGER=cat",
		"LC_ALL=C",
	)
	var stdout, stderr limitedBuffer
	stdout.limit = gitMaxOutput
	stderr.limit = 64 << 10
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if hasInput {
		cmd.Stdin = strings.NewReader(input)
	}
	err := cmd.Run()
	if ctx.Err() == context.DeadlineExceeded {
		return "", repoError(errGitTimeout+"Git command timed out")
	}
	if err != nil {
		if gitExecMissing(err) {
			return "", repoError(errGitMissing + "Git executable not found: " + command.name)
		}
		if stdout.err != nil || stderr.err != nil {
			return "", repoError(errGitTooLarge + "Git output exceeded the size limit")
		}
		detail := strings.TrimSpace(stderr.String())
		if detail == "" {
			detail = err.Error()
		}
		return "", repoError(errGitOperation + detail)
	}
	return stdout.String(), nil
}

// gitRepoRoot resolves the nearest repository root for a file or directory.
func gitRepoRoot(target string) (string, error) {
	absolute, err := filepath.Abs(target)
	if err != nil {
		return "", repoError(errGitOperation + err.Error())
	}
	info, statErr := os.Stat(absolute)
	directory := absolute
	if statErr == nil && !info.IsDir() {
		directory = filepath.Dir(absolute)
	} else if statErr != nil {
		directory = filepath.Dir(absolute)
	}
	out, err := runGitRepo(directory, time.Duration(loadGitSettings().TimeoutSeconds)*time.Second, "", false,
		"rev-parse", "--show-toplevel")
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "not a git repository") {
			return "", repoError(errGitNotRepo + "Not inside a Git work tree")
		}
		return "", err
	}
	root := strings.TrimSpace(out)
	if root == "" {
		return "", repoError(errGitNotRepo + "Not inside a Git work tree")
	}
	return filepath.Clean(root), nil
}

// GitSnapshot reads the full repository state for a path inside a work tree.
func (a *App) GitSnapshot(path string) (GitSnapshot, error) {
	root, err := gitRepoRoot(path)
	if err != nil {
		if strings.Contains(err.Error(), errGitNotRepo) {
			return emptyGitSnapshot(), nil
		}
		return emptyGitSnapshot(), err
	}
	statusOut, err := runGitRepo(root, gitStatusTimeout, "", false,
		"status", "--porcelain=v2", "--branch", "-z", "--untracked-files=normal")
	if err != nil {
		return emptyGitSnapshot(), err
	}
	remoteOut, err := runGitRepo(root, gitStatusTimeout, "", false, "remote", "-v")
	if err != nil {
		return emptyGitSnapshot(), err
	}
	gitDirOut, err := runGitRepo(root, time.Duration(loadGitSettings().TimeoutSeconds)*time.Second, "", false,
		"rev-parse", "--absolute-git-dir")
	if err != nil {
		return emptyGitSnapshot(), err
	}
	snapshot := emptyGitSnapshot()
	snapshot.InRepo = true
	snapshot.Root = root
	snapshot.Branch, snapshot.Detached, snapshot.Upstream, snapshot.Ahead, snapshot.Behind, snapshot.Changes = parseRepoStatus(statusOut)
	snapshot.Remotes = parseRemoteList(remoteOut)
	snapshot.Operation = detectRepoOperation(strings.TrimSpace(gitDirOut))
	return snapshot, nil
}

func changeKind(indexStatus, worktreeStatus string, untracked, conflicted bool) string {
	if untracked {
		return "untracked"
	}
	if conflicted {
		return "conflicted"
	}
	code := indexStatus
	if code == "." || code == "" {
		code = worktreeStatus
	}
	switch code {
	case "A":
		return "added"
	case "D":
		return "deleted"
	case "R":
		return "renamed"
	case "C":
		return "copied"
	case "U":
		return "conflicted"
	default:
		return "modified"
	}
}

// parseRepoStatus parses `git status --porcelain=v2 --branch -z`.
func parseRepoStatus(output string) (string, bool, string, int, int, []GitChange) {
	var branch, upstream string
	var detached bool
	var ahead, behind int
	changes := make([]GitChange, 0)
	tokens := strings.Split(output, "\x00")
	for i := 0; i < len(tokens); i++ {
		record := tokens[i]
		if record == "" {
			continue
		}
		switch {
		case strings.HasPrefix(record, "# branch.head "):
			value := strings.TrimSpace(strings.TrimPrefix(record, "# branch.head "))
			if value == "(detached)" {
				detached = true
				branch = ""
			} else {
				branch = value
			}
			continue
		case strings.HasPrefix(record, "# branch.upstream "):
			upstream = strings.TrimSpace(strings.TrimPrefix(record, "# branch.upstream "))
			continue
		case strings.HasPrefix(record, "# branch.ab "):
			var a, b int
			if _, err := fmt.Sscanf(strings.TrimPrefix(record, "# branch.ab "), "+%d -%d", &a, &b); err == nil {
				ahead, behind = a, b
			}
			continue
		case strings.HasPrefix(record, "# "):
			continue
		}
		if record[0] == '?' {
			path := record[2:]
			if path != "" {
				changes = append(changes, GitChange{
					Path: path, Kind: "untracked", Unstaged: true, Untracked: true,
					IndexStatus: "?", WorktreeStatus: "?",
				})
			}
			continue
		}
		kind := record[0]
		if kind != '1' && kind != '2' && kind != 'u' {
			continue
		}
		fields := strings.Split(record, " ")
		xy := ".."
		if len(fields) > 1 {
			xy = fields[1]
		}
		indexStatus, worktreeStatus := ".", "."
		if len(xy) > 0 {
			indexStatus = string(xy[0])
		}
		if len(xy) > 1 {
			worktreeStatus = string(xy[1])
		}
		conflicted := kind == 'u'
		isRename := kind == '2'
		pathIndex := 8
		if isRename {
			pathIndex = 9
		} else if conflicted {
			pathIndex = 10
		}
		path := ""
		if len(fields) > pathIndex {
			path = strings.Join(fields[pathIndex:], " ")
		}
		if path == "" {
			continue
		}
		change := GitChange{
			Path: path,
			Kind: changeKind(indexStatus, worktreeStatus, false, conflicted),
			Staged: indexStatus != "." && indexStatus != "?",
			Unstaged: worktreeStatus != ".",
			Conflicted: conflicted,
			IndexStatus: indexStatus,
			WorktreeStatus: worktreeStatus,
		}
		if isRename && i+1 < len(tokens) {
			change.OrigPath = tokens[i+1]
			i++
		}
		changes = append(changes, change)
	}
	sort.Slice(changes, func(i, j int) bool { return changes[i].Path < changes[j].Path })
	return branch, detached, upstream, ahead, behind, changes
}

// parseRemoteList parses `git remote -v`, keeping the fetch URL per name.
func parseRemoteList(output string) []GitRemote {
	found := make(map[string]string)
	for _, line := range strings.Split(output, "\n") {
		match := remoteLinePattern.FindStringSubmatch(strings.TrimRight(line, "\r"))
		if match == nil {
			continue
		}
		name, url, kind := match[1], match[2], match[3]
		if kind == "fetch" {
			found[name] = url
		} else if _, exists := found[name]; !exists {
			found[name] = url
		}
	}
	remotes := make([]GitRemote, 0, len(found))
	for name, url := range found {
		remotes = append(remotes, GitRemote{Name: name, URL: url})
	}
	sort.Slice(remotes, func(i, j int) bool { return remotes[i].Name < remotes[j].Name })
	return remotes
}

var remoteLinePattern = regexp.MustCompile(`^(.*?)\t(.*) \((fetch|push)\)$`)

// detectRepoOperation checks marker files inside the git directory.
func detectRepoOperation(gitDir string) string {
	if gitDir == "" {
		return ""
	}
	candidates := []struct {
		file string
		kind string
	}{
		{"MERGE_HEAD", "merge"},
		{"rebase-merge", "rebase"},
		{"rebase-apply", "rebase"},
		{"CHERRY_PICK_HEAD", "cherry-pick"},
	}
	for _, candidate := range candidates {
		if _, err := os.Stat(filepath.Join(gitDir, candidate.file)); err == nil {
			return candidate.kind
		}
	}
	return ""
}

// validateRepoPaths rejects absolute paths and traversal outside the repo.
func validateRepoPaths(root string, paths []string) error {
	if len(paths) == 0 {
		return repoError(errGitOperation + "No paths supplied")
	}
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return err
	}
	for _, p := range paths {
		if p == "" || filepath.IsAbs(p) {
			return repoError(errGitOperation + "Invalid repository path: " + p)
		}
		joined, err := filepath.Abs(filepath.Join(absRoot, p))
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(absRoot, joined)
		if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return repoError(errGitOperation + "Path outside repository: " + p)
		}
	}
	return nil
}

// GitStage stages the given repo-relative paths.
func (a *App) GitStage(root string, paths []string) (GitSnapshot, error) {
	if err := validateRepoPaths(root, paths); err != nil {
		return emptyGitSnapshot(), err
	}
	args := append([]string{"--literal-pathspecs", "add", "--"}, paths...)
	if _, err := runGitRepo(root, time.Duration(loadGitSettings().TimeoutSeconds)*time.Second, "", false, args...); err != nil {
		return emptyGitSnapshot(), err
	}
	return a.GitSnapshot(root)
}

// GitUnstage removes paths from the index; empty repos fall back to rm --cached.
func (a *App) GitUnstage(root string, paths []string) (GitSnapshot, error) {
	if err := validateRepoPaths(root, paths); err != nil {
		return emptyGitSnapshot(), err
	}
	args := append([]string{"restore", "--staged", "--"}, paths...)
	_, err := runGitRepo(root, time.Duration(loadGitSettings().TimeoutSeconds)*time.Second, "", false, args...)
	if err != nil {
		text := strings.ToLower(err.Error())
		if !strings.Contains(text, "head") && !strings.Contains(text, "ambiguous") {
			return emptyGitSnapshot(), err
		}
		fallback := append([]string{"rm", "-r", "--cached", "--quiet", "--"}, paths...)
		if _, err := runGitRepo(root, time.Duration(loadGitSettings().TimeoutSeconds)*time.Second, "", false, fallback...); err != nil {
			return emptyGitSnapshot(), err
		}
	}
	return a.GitSnapshot(root)
}

// GitCommit commits staged changes; amend rewrites the last commit.
func (a *App) GitCommit(root, message string, amend bool) (GitSnapshot, error) {
	if strings.TrimSpace(message) == "" {
		return emptyGitSnapshot(), repoError(errGitOperation + "Commit message is empty")
	}
	args := []string{"commit", "--file", "-"}
	if amend {
		args = append(args, "--amend")
	}
	if _, err := runGitRepo(root, gitCommitTimeout, message, true, args...); err != nil {
		return emptyGitSnapshot(), err
	}
	return a.GitSnapshot(root)
}

// GitPull pulls from the configured upstream; rebase strategy overrides config.
func (a *App) GitPull(root, strategy string) (GitSnapshot, error) {
	args := []string{"pull"}
	if strategy == "rebase" {
		args = append(args, "--rebase")
	}
	if _, err := runGitRepo(root, gitNetworkTimeout, "", false, args...); err != nil {
		return emptyGitSnapshot(), err
	}
	return a.GitSnapshot(root)
}

// GitPush pushes to upstream, optionally setting upstream on first push.
func (a *App) GitPush(root string, setUpstream, force bool) (GitSnapshot, error) {
	args := []string{"push"}
	if force {
		args = append(args, "--force")
	}
	if setUpstream {
		snapshot, err := a.GitSnapshot(root)
		if err != nil {
			return emptyGitSnapshot(), err
		}
		if snapshot.Detached || snapshot.Branch == "" {
			return emptyGitSnapshot(), repoError(errGitOperation + "Detached HEAD cannot set upstream")
		}
		remote := pickGoRemote(snapshot.Remotes)
		if remote == nil {
			return emptyGitSnapshot(), repoError(errGitOperation + "No remote configured")
		}
		args = append(args, "-u", remote.Name, snapshot.Branch)
	}
	if _, err := runGitRepo(root, gitNetworkTimeout, "", false, args...); err != nil {
		return emptyGitSnapshot(), err
	}
	return a.GitSnapshot(root)
}

// pickGoRemote prefers origin, otherwise the first configured remote.
func pickGoRemote(remotes []GitRemote) *GitRemote {
	for i := range remotes {
		if remotes[i].Name == "origin" {
			return &remotes[i]
		}
	}
	if len(remotes) > 0 {
		return &remotes[0]
	}
	return nil
}

// GitLog lists recent repository commits with pagination.
func (a *App) GitLog(root string, limit, skip int) ([]GitRepoCommit, error) {
	if limit < 1 || limit > 200 {
		limit = 50
	}
	if skip < 0 {
		skip = 0
	}
	format := `--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1e`
	args := []string{"log", "-n", strconv.Itoa(limit), "--skip", strconv.Itoa(skip), format}
	out, err := runGitRepo(root, time.Duration(loadGitSettings().TimeoutSeconds)*time.Second, "", false, args...)
	if err != nil {
		if strings.Contains(err.Error(), "does not have any commits") || strings.Contains(err.Error(), "unknown revision") {
			return []GitRepoCommit{}, nil
		}
		return nil, err
	}
	return parseRepoLog(out), nil
}

// parseRepoLog parses `git log --pretty=format:...%x1e` records.
func parseRepoLog(output string) []GitRepoCommit {
	commits := make([]GitRepoCommit, 0)
	for _, record := range strings.Split(output, "\x1e") {
		clean := strings.TrimLeft(record, "\r\n")
		if strings.TrimSpace(clean) == "" {
			continue
		}
		fields := strings.Split(clean, "\x1f")
		if len(fields) < 5 || fields[0] == "" || fields[1] == "" {
			continue
		}
		commits = append(commits, GitRepoCommit{
			Hash: fields[0], ShortHash: fields[1], Subject: fields[2],
			Author: fields[3], Date: fields[4],
		})
	}
	return commits
}

// GitCommitDetail returns the full message and files of one commit.
func (a *App) GitCommitDetail(root, hash string) (GitCommitDetail, error) {
	trimmed := strings.TrimSpace(hash)
	if !repoRefPattern.MatchString(trimmed) {
		return GitCommitDetail{}, repoError(errGitOperation + "Invalid commit reference: " + hash)
	}
	format := `--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1f%b%x1f%B`
	meta, err := runGitRepo(root, time.Duration(loadGitSettings().TimeoutSeconds)*time.Second, "", false,
		"show", "-s", format, trimmed)
	if err != nil {
		return GitCommitDetail{}, err
	}
	fields := strings.Split(meta, "\x1f")
	filesOut, err := runGitRepo(root, time.Duration(loadGitSettings().TimeoutSeconds)*time.Second, "", false,
		"show", "--first-parent", "--root", "--name-only", "-z", "--format=", trimmed)
	if err != nil {
		return GitCommitDetail{}, err
	}
	files := make([]string, 0)
	for _, token := range strings.Split(filesOut, "\x00") {
		value := strings.TrimSpace(strings.TrimLeft(token, "\r\n"))
		if value != "" {
			files = append(files, value)
		}
	}
	detail := GitCommitDetail{
		Hash: trimmed, ShortHash: trimmed, Files: files,
	}
	if len(fields) > 0 && fields[0] != "" {
		detail.Hash = fields[0]
	}
	if len(fields) > 1 && fields[1] != "" {
		detail.ShortHash = fields[1]
	}
	if len(fields) > 2 {
		detail.Subject = fields[2]
	}
	if len(fields) > 3 {
		detail.Author = fields[3]
	}
	if len(fields) > 4 {
		detail.Date = fields[4]
	}
	if len(fields) > 5 {
		detail.Body = strings.TrimSpace(fields[5])
	}
	if len(fields) > 6 {
		detail.RawMessage = fields[6]
	}
	return detail, nil
}
