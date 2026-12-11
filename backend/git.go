package backend

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Git errors carry a code prefix that the renderer uses for localized messages.
const (
	errGitMissing    = "E_GIT_MISSING: "
	errGitTimeout    = "E_GIT_TIMEOUT: "
	errGitNotRepo    = "E_GIT_NOT_REPO: "
	errGitTooLarge   = "E_GIT_TOO_LARGE: "
	errGitOperation  = "E_GIT_OPERATION: "
	errGitInvalidRef = "E_GIT_INVALID_REF: "
)

const (
	gitMaxOutput  = 8 << 20
	lfsPointer    = "version https://git-lfs.github.com/spec/v1"
	defaultGitCmd = "git"
	defaultGitTO  = 5
)

// refPattern allows branch, tag, HEAD~n and commit ids, but never an option.
var refPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/~^@{}-]{0,119}$`)

// GitTextResult carries the baseline text for one side of a comparison.
// Text is nil when the baseline does not contain the file.
type GitTextResult struct {
	InRepo   bool    `json:"inRepo"`
	RepoRoot string  `json:"repoRoot"`
	Text     *string `json:"text"`
	Label    string  `json:"label"`
	Reason   string  `json:"reason"`
}

// GitCommit is one entry in the file history used by the commit picker.
type GitCommit struct {
	Hash      string `json:"hash"`
	ShortHash string `json:"shortHash"`
	Subject   string `json:"subject"`
	Author    string `json:"author"`
	Date      string `json:"date"`
	Body      string `json:"body"`
}

// gitCommand is a parsed executable plus fixed prefix arguments.
type gitCommand struct {
	name  string
	prefix []string
}

// parseGitCommand splits a configured command line into an executable and
// prefix args. Quoted paths and command prefixes such as `wsl git` are valid.
func parseGitCommand(line string) gitCommand {
	raw := strings.TrimSpace(line)
	if raw == "" {
		return gitCommand{name: defaultGitCmd}
	}
	tokens := []string{}
	var current strings.Builder
	var quote rune
	for _, r := range raw {
		if quote != 0 {
			if r == quote {
				quote = 0
			} else {
				current.WriteRune(r)
			}
			continue
		}
		switch r {
		case '\'', '"':
			quote = r
		case ' ', '\t':
			if current.Len() > 0 {
				tokens = append(tokens, current.String())
				current.Reset()
			}
		default:
			current.WriteRune(r)
		}
	}
	if current.Len() > 0 {
		tokens = append(tokens, current.String())
	}
	if len(tokens) == 0 {
		return gitCommand{name: defaultGitCmd}
	}
	return gitCommand{name: tokens[0], prefix: tokens[1:]}
}

type gitSettings struct {
	Command        string `json:"command"`
	TimeoutSeconds int    `json:"timeoutSeconds"`
	HistoryPageSize int   `json:"historyPageSize"`
}

// loadGitSettings reads the persisted settings file directly so Go and the
// renderer always use the same configuration. Missing fields use defaults.
func loadGitSettings() gitSettings {
	result := gitSettings{Command: defaultGitCmd, TimeoutSeconds: defaultGitTO, HistoryPageSize: 20}
	path, err := settingsPath()
	if err != nil {
		return result
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return result
	}
	var envelope struct {
		Git gitSettings `json:"git"`
	}
	if err := json.Unmarshal(data, &envelope); err != nil {
		return result
	}
	if strings.TrimSpace(envelope.Git.Command) != "" {
		result.Command = strings.TrimSpace(envelope.Git.Command)
	}
	if envelope.Git.TimeoutSeconds >= 1 && envelope.Git.TimeoutSeconds <= 60 {
		result.TimeoutSeconds = envelope.Git.TimeoutSeconds
	}
	if envelope.Git.HistoryPageSize >= 10 && envelope.Git.HistoryPageSize <= 100 {
		result.HistoryPageSize = envelope.Git.HistoryPageSize
	}
	return result
}

type limitedBuffer struct {
	bytes.Buffer
	limit int
	err   error
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	if b.err != nil {
		return 0, b.err
	}
	if len(p) > b.limit-b.Len() {
		_, b.err = b.WriteString("output limit exceeded")
		return 0, b.err
	}
	return b.Buffer.Write(p)
}

// runGit executes a read-only Git command with a timeout, no shell and stable
// environment. All arguments are fixed by the caller, never assembled from raw
// user input.
func runGit(ctx context.Context, dir string, command gitCommand, timeout int, args ...string) (string, error) {
	if timeout < 1 || timeout > 60 {
		timeout = defaultGitTO
	}
	runCtx, cancel := context.WithTimeout(ctx, time.Duration(timeout)*time.Second)
	defer cancel()
	all := append(append([]string{}, command.prefix...), args...)
	cmd := exec.CommandContext(runCtx, command.name, all...)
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
	err := cmd.Run()
	if errors.Is(runCtx.Err(), context.DeadlineExceeded) {
		return "", errors.New(errGitTimeout + "Git command timed out")
	}
	if err != nil {
		var execErr *exec.Error
		var pathErr *os.PathError
		switch {
		case errors.As(err, &execErr) || errors.As(err, &pathErr):
			return "", errors.New(errGitMissing + "Git executable not found: " + command.name)
		case stdout.err != nil || stderr.err != nil:
			return "", errors.New(errGitTooLarge + "Git output exceeded the size limit")
		default:
			detail := strings.TrimSpace(stderr.String())
			if detail == "" {
				detail = err.Error()
			}
			return "", errors.New(errGitOperation + detail)
		}
	}
	return stdout.String(), nil
}

// resolveRepoRoot returns the nearest repository root for a file directory.
func resolveRepoRoot(ctx context.Context, dir string, command gitCommand, timeout int) (string, error) {
	root, err := runGit(ctx, dir, command, timeout, "rev-parse", "--show-toplevel")
	if err != nil {
		if strings.Contains(err.Error(), "not a git repository") {
			return "", errors.New(errGitNotRepo + "Not inside a Git work tree")
		}
		return "", err
	}
	root = strings.TrimSpace(root)
	if root == "" {
		return "", errors.New(errGitNotRepo + "Not inside a Git work tree")
	}
	return filepath.Clean(root), nil
}

// gitSide discovers the repository root and validates that the file stays
// inside it. The returned directory is the file's parent so pathspecs can use
// the portable `./<name>` form.
func gitSide(ctx context.Context, path string) (string, string, string, gitCommand, int, error) {
	settings := loadGitSettings()
	command := parseGitCommand(settings.Command)
	absolute, err := filepath.Abs(path)
	if err != nil {
		return "", "", "", command, settings.TimeoutSeconds, errors.New(errGitOperation + err.Error())
	}
	directory := filepath.Dir(absolute)
	root, err := resolveRepoRoot(ctx, directory, command, settings.TimeoutSeconds)
	if err != nil {
		return "", "", "", command, settings.TimeoutSeconds, err
	}
	relative, err := filepath.Rel(root, absolute)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return "", "", "", command, settings.TimeoutSeconds, errors.New(errGitOperation + "File is outside the repository root")
	}
	return directory, root, relative, command, settings.TimeoutSeconds, nil
}

// GitText reads one side of a comparison from Git objects, the index, or the
// work tree. The renderer supplies the editor buffer itself for dirty diffs.
func (a *App) GitText(path, side, ref string) (GitTextResult, error) {
	result := GitTextResult{Label: side}
	directory, root, _, command, timeout, err := gitSide(context.Background(), path)
	if err != nil {
		if strings.Contains(err.Error(), errGitNotRepo) {
			return result, nil
		}
		return result, err
	}
	result.InRepo = true
	result.RepoRoot = root
	base := filepath.Base(path)
	switch side {
	case "worktree":
		result.Label = "工作区"
		data, err := os.ReadFile(filepath.Join(directory, base))
		if err != nil {
			result.Reason = "blob-missing"
			return result, nil
		}
		text := string(data)
		result.Text = &text
		return result, nil
	case "head", "index", "commit":
	default:
		return result, errors.New(errGitOperation + "Unsupported diff side: " + side)
	}

	spec := ""
	switch side {
	case "head":
		result.Label = "HEAD"
		spec = "HEAD:./" + base
	case "index":
		result.Label = "暂存区"
		spec = ":./" + base
	case "commit":
		trimmed := strings.TrimSpace(ref)
		result.Label = trimmed
		if !refPattern.MatchString(trimmed) {
			result.Reason = "invalid-ref"
			return result, nil
		}
		hash, err := runGit(context.Background(), directory, command, timeout,
			"rev-parse", "--verify", "--quiet", trimmed+"^{commit}")
		if err != nil || strings.TrimSpace(hash) == "" {
			result.Reason = "invalid-ref"
			return result, nil
		}
		spec = strings.TrimSpace(hash) + ":./" + base
	}

	text, err := runGit(context.Background(), directory, command, timeout, "cat-file", "blob", spec)
	if err != nil {
		message := err.Error()
		switch {
		case side == "head" && (strings.Contains(message, "invalid object name") || strings.Contains(message, "Not a valid object name") || strings.Contains(message, "ambiguous argument")):
			result.Reason = "no-head"
		case strings.Contains(message, "exists on disk, but not in"):
			result.Reason = "untracked"
		default:
			tracked, trackErr := runGit(context.Background(), directory, command, timeout,
				"ls-files", "--error-unmatch", "--", base)
			if trackErr != nil || strings.TrimSpace(tracked) == "" {
				result.Reason = "untracked"
			} else {
				result.Reason = "blob-missing"
			}
		}
		return result, nil
	}
	if strings.HasPrefix(text, lfsPointer) {
		result.Reason = "lfs"
	}
	clean := stripBom(text)
	result.Text = &clean
	return result, nil
}

// GitResolveRef validates a commit reference and returns its full hash.
func (a *App) GitResolveRef(path, ref string) (string, error) {
	trimmed := strings.TrimSpace(ref)
	if !refPattern.MatchString(trimmed) {
		return "", errors.New(errGitInvalidRef + "Invalid commit reference")
	}
	directory, _, _, command, timeout, err := gitSide(context.Background(), path)
	if err != nil {
		return "", err
	}
	hash, err := runGit(context.Background(), directory, command, timeout,
		"rev-parse", "--verify", "--quiet", trimmed+"^{commit}")
	if err != nil || strings.TrimSpace(hash) == "" {
		return "", errors.New(errGitInvalidRef + "Unresolved commit reference: " + trimmed)
	}
	return strings.TrimSpace(hash), nil
}

// GitFileLog lists commits that touched a file, following renames.
func (a *App) GitFileLog(path string, limit, skip int) ([]GitCommit, error) {
	directory, _, relative, command, timeout, err := gitSide(context.Background(), path)
	if err != nil {
		return nil, err
	}
	if limit < 1 || limit > 200 {
		limit = 20
	}
	if skip < 0 {
		skip = 0
	}
	fetch := limit + skip
	if fetch > 1000 {
		fetch = 1000
	}
	format := `--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1f%B%x1e`
	output, err := runGit(context.Background(), directory, command, timeout,
		"log", "--follow", "--full-history", "-n", fmt.Sprint(fetch), format,
		"--", filepath.ToSlash(relative))
	if err != nil {
		if strings.Contains(err.Error(), "does not have any commits") || strings.Contains(err.Error(), "unknown revision") {
			return []GitCommit{}, nil
		}
		return nil, err
	}
	commits := parseGitLog([]byte(output))
	if skip >= len(commits) {
		return []GitCommit{}, nil
	}
	end := skip + limit
	if end > len(commits) {
		end = len(commits)
	}
	return commits[skip:end], nil
}

func parseGitLog(data []byte) []GitCommit {
	blocks := bytes.Split(data, []byte{0x1e})
	commits := make([]GitCommit, 0, len(blocks))
	for _, block := range blocks {
		fields := bytes.Split(bytes.TrimSpace(block), []byte{0x1f})
		if len(fields) < 5 {
			continue
		}
		commits = append(commits, GitCommit{
			Hash:      string(fields[0]),
			ShortHash: string(fields[1]),
			Subject:   string(fields[2]),
			Author:    string(fields[3]),
			Date:      string(fields[4]),
			Body:      strings.TrimSpace(string(fields[5])),
		})
	}
	return commits
}

func stripBom(text string) string {
	return strings.TrimPrefix(text, "\ufeff")
}
