package backend

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseRepoStatus(t *testing.T) {
	output := "# branch.head main\x00# branch.upstream origin/main\x00# branch.ab +2 -1\x00" +
		"1 .M N... 100644 100644 100644 aaa bbb note.md\x00" +
		"1 A. N... 000000 100644 000000 000000 ccc added.md\x00" +
		"? untracked.md\x00"
	branch, detached, upstream, ahead, behind, changes := parseRepoStatus(output)
	if branch != "main" || detached || upstream != "origin/main" || ahead != 2 || behind != 1 {
		t.Fatalf("bad header: branch=%q detached=%v upstream=%q ahead=%d behind=%d", branch, detached, upstream, ahead, behind)
	}
	if len(changes) != 3 {
		t.Fatalf("got %d changes, want 3: %+v", len(changes), changes)
	}
	if changes[0].Path != "added.md" || !changes[0].Staged || changes[0].Kind != "added" {
		t.Errorf("unexpected staged change: %+v", changes[0])
	}
	if changes[1].Path != "note.md" || !changes[1].Unstaged || changes[1].Staged {
		t.Errorf("unexpected unstaged change: %+v", changes[1])
	}
	if changes[2].Path != "untracked.md" || !changes[2].Untracked {
		t.Errorf("unexpected untracked change: %+v", changes[2])
	}
}

func TestParseRemoteListPrefersFetchURL(t *testing.T) {
	output := "origin\thttps://example.com/repo.git (fetch)\n" +
		"origin\thttps://example.com/repo.git (push)\n" +
		"backup\tgit@host:backup.git (fetch)\n"
	remotes := parseRemoteList(output)
	if len(remotes) != 2 {
		t.Fatalf("got %d remotes, want 2: %+v", len(remotes), remotes)
	}
	if remotes[0].Name != "backup" || remotes[1].Name != "origin" || remotes[1].URL != "https://example.com/repo.git" {
		t.Errorf("unexpected remotes: %+v", remotes)
	}
}

func TestDetectRepoOperation(t *testing.T) {
	gitDir := t.TempDir()
	if got := detectRepoOperation(gitDir); got != "" {
		t.Errorf("empty git dir operation = %q", got)
	}
	if err := os.WriteFile(filepath.Join(gitDir, "MERGE_HEAD"), []byte("abc"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := detectRepoOperation(gitDir); got != "merge" {
		t.Errorf("merge operation = %q", got)
	}
}

func TestValidateRepoPaths(t *testing.T) {
	root := t.TempDir()
	if err := validateRepoPaths(root, []string{"a.md"}); err != nil {
		t.Errorf("relative path rejected: %v", err)
	}
	if err := validateRepoPaths(root, []string{"../outside.md"}); err == nil {
		t.Error("traversal path accepted")
	}
	if err := validateRepoPaths(root, []string{filepath.Join(root, "a.md")}); err == nil {
		t.Error("absolute path accepted")
	}
}

func TestGitRepoSnapshotStageCommitLog(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	repo := gitTestRepo(t)
	path := filepath.Join(repo, "note.md")
	if err := os.WriteFile(path, []byte("first\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	gitTestCommand(t, repo, "commit", "-q", "-m", "first commit")

	app := &App{}
	snapshot, err := app.GitSnapshot(repo)
	if err != nil || !snapshot.InRepo || snapshot.Branch == "" {
		t.Fatalf("snapshot = %+v, %v", snapshot, err)
	}
	if len(snapshot.Changes) != 0 {
		t.Fatalf("clean repo has %d changes", len(snapshot.Changes))
	}

	if err := os.WriteFile(path, []byte("second\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	snapshot, err = app.GitSnapshot(repo)
	if err != nil || len(snapshot.Changes) != 1 || snapshot.Changes[0].Kind != "modified" {
		t.Fatalf("modified snapshot = %+v, %v", snapshot, err)
	}

	snapshot, err = app.GitStage(repo, []string{"note.md"})
	if err != nil || len(snapshot.Changes) != 1 || !snapshot.Changes[0].Staged {
		t.Fatalf("staged snapshot = %+v, %v", snapshot, err)
	}

	snapshot, err = app.GitCommit(repo, "second commit", false)
	if err != nil || len(snapshot.Changes) != 0 {
		t.Fatalf("after commit snapshot = %+v, %v", snapshot, err)
	}

	commits, err := app.GitLog(repo, 20, 0)
	if err != nil || len(commits) != 2 {
		t.Fatalf("log = %+v, %v", commits, err)
	}
	if commits[0].Subject != "second commit" || commits[1].Subject != "first commit" {
		t.Errorf("unexpected log order: %+v", commits)
	}

	detail, err := app.GitCommitDetail(repo, commits[0].Hash)
	if err != nil {
		t.Fatal(err)
	}
	if detail.Subject != "second commit" || detail.RawMessage == "" {
		t.Errorf("unexpected detail: %+v", detail)
	}
	if len(detail.Files) != 1 || !strings.HasSuffix(detail.Files[0], "note.md") {
		t.Errorf("unexpected detail files: %+v", detail.Files)
	}
	if len(detail.FileChanges) != 1 || detail.FileChanges[0].Status != "M" ||
		!strings.HasSuffix(detail.FileChanges[0].Path, "note.md") {
		t.Errorf("unexpected detail file changes: %+v", detail.FileChanges)
	}
}

func TestParseCommitFilesStatuses(t *testing.T) {
	output := "A\x00added.md\x00M\x00modified.md\x00D\x00deleted.md\x00R100\x00renamed.md\x00old.md\x00"
	files, changes := parseCommitFiles(output)
	if len(files) != 4 || len(changes) != 4 {
		t.Fatalf("got %d files / %d changes, want 4 each", len(files), len(changes))
	}
	want := []string{"A", "M", "D", "R"}
	for i, change := range changes {
		if change.Status != want[i] {
			t.Errorf("change %d status = %q, want %q", i, change.Status, want[i])
		}
	}
	if changes[3].Path != "renamed.md" {
		t.Errorf("rename path = %q, want renamed.md", changes[3].Path)
	}
}

func TestGitRepoAmendAndUnstage(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	repo := gitTestRepo(t)
	if err := os.WriteFile(filepath.Join(repo, "note.md"), []byte("one\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	gitTestCommand(t, repo, "commit", "-q", "-m", "original")

	app := &App{}
	snapshot, err := app.GitCommit(repo, "amended message", true)
	if err != nil {
		t.Fatal(err)
	}
	commits, err := app.GitLog(repo, 5, 0)
	if err != nil || len(commits) != 1 || commits[0].Subject != "amended message" {
		t.Fatalf("amend log = %+v, %v", commits, err)
	}

	if err := os.WriteFile(filepath.Join(repo, "note.md"), []byte("two\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := app.GitStage(repo, []string{"note.md"}); err != nil {
		t.Fatal(err)
	}
	snapshot, err = app.GitUnstage(repo, []string{"note.md"})
	if err != nil || len(snapshot.Changes) != 1 || snapshot.Changes[0].Staged {
		t.Fatalf("after unstage = %+v, %v", snapshot, err)
	}
}

func TestGitRepoSnapshotOutsideRepo(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	snapshot, err := (&App{}).GitSnapshot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.InRepo {
		t.Errorf("non-repo path reported inRepo = true")
	}
}

func TestParseRepoLogWithCommitter(t *testing.T) {
	output := "abc1234\x1fabc1234\x1ffirst subject\x1fAuthor\x1f2026-01-01T10:00:00+08:00\x1fCommitter\x1f2026-01-02T11:00:00+08:00\x1e" +
		"def5678\x1fdef5678\x1fsecond subject\x1fAuthor2\x1f2025-12-01T09:00:00+08:00\x1fCommitter2\x1f2025-12-02T10:00:00+08:00\x1e"
	commits := parseRepoLog(output)
	if len(commits) != 2 {
		t.Fatalf("got %d commits, want 2", len(commits))
	}
	if commits[0].CommitterName != "Committer" || commits[0].CommitterDate != "2026-01-02T11:00:00+08:00" {
		t.Errorf("unexpected committer fields: %+v", commits[0])
	}
	if commits[1].Author != "Author2" || commits[1].Date != "2025-12-01T09:00:00+08:00" {
		t.Errorf("unexpected author fields: %+v", commits[1])
	}
}

func TestParseRepoStatusSubmodule(t *testing.T) {
	output := "1 .M N... 160000 160000 160000 aaa bbb libs/dep\x00"
	_, _, _, _, _, changes := parseRepoStatus(output)
	if len(changes) != 1 || !changes[0].Submodule || changes[0].Kind != "modified" {
		t.Fatalf("unexpected submodule change: %+v", changes)
	}
}

func TestGitRepoCheckoutAndAbort(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	repo := gitTestRepo(t)
	if err := os.WriteFile(filepath.Join(repo, "note.md"), []byte("one\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	gitTestCommand(t, repo, "commit", "-q", "-m", "base")
	gitTestCommand(t, repo, "checkout", "-qb", "feature")

	app := &App{}
	snapshot, err := app.GitCheckout(repo, "feature")
	if err != nil || snapshot.Branch != "feature" {
		t.Fatalf("checkout = %+v, %v", snapshot, err)
	}
	if _, err := app.GitCheckout(repo, "--upload-pack"); err == nil {
		t.Error("option-like ref accepted")
	}

	if _, err := app.GitAbort(repo); err == nil {
		t.Error("abort with no operation should fail")
	}
}

func TestGitReposDiscoversNested(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	root := t.TempDir()
	gitTestCommand(t, root, "init", "-q")
	nested := filepath.Join(root, "nested")
	if err := os.MkdirAll(nested, 0o755); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, nested, "init", "-q")

	repos, err := (&App{}).GitRepos([]string{root})
	if err != nil {
		t.Fatal(err)
	}
	if len(repos) != 2 {
		t.Fatalf("got %d repos, want 2: %+v", len(repos), repos)
	}
	if repos[0].Path != filepath.Clean(root) || repos[1].Path != filepath.Clean(nested) {
		t.Errorf("unexpected repo order: %+v", repos)
	}
}

func TestGitLogArgsFilter(t *testing.T) {
	filter := GitLogFilter{
		Author: "alice", AuthorOn: true,
		Message: "fix bug", MessageOn: true,
		Since: "2024-01-01", SinceOn: true,
		Until: "2024-12-31", UntilOn: true,
		CommitID: "abc1234", CommitIDOn: true,
	}
	args := gitLogArgs(50, 10, filter)
	joined := strings.Join(args, "\x00")
	for _, want := range []string{
		"--regexp-ignore-case", "--author=alice", "--grep=fix bug",
		"--since=2024-01-01", "--until=2024-12-31", "abc1234",
		"-n", "50", "--skip", "10",
	} {
		if !strings.Contains(joined, want) {
			t.Errorf("args %v missing %q", args, want)
		}
	}
	// commit id must be a standalone argument, never folded into an option.
	formatSeen := false
	for _, arg := range args {
		if arg == "abc1234" {
			formatSeen = true
		}
	}
	if !formatSeen {
		t.Errorf("commit id not passed as its own argument: %v", args)
	}
}

func TestGitLogArgsDisabledAndUnsafe(t *testing.T) {
	// Disabled criteria are omitted even when their value is set.
	args := gitLogArgs(20, 0, GitLogFilter{Author: "alice", Message: "x", CommitID: "--all", CaseSensitive: true})
	joined := strings.Join(args, "\x00")
	for _, unwanted := range []string{"--author=", "--grep=", "--all"} {
		if strings.Contains(joined, unwanted) {
			t.Errorf("disabled/unsafe criterion leaked into args: %v", args)
		}
	}
	// Case-sensitive mode does not add ignore-case.
	if strings.Contains(joined, "--regexp-ignore-case") {
		t.Errorf("unexpected ignore-case flag: %v", args)
	}
	// Case-insensitive mode adds it.
	args = gitLogArgs(20, 0, GitLogFilter{CaseSensitive: false})
	if !strings.Contains(strings.Join(args, "\x00"), "--regexp-ignore-case") {
		t.Errorf("missing ignore-case flag: %v", args)
	}
}

func TestGitLogFilteredAuthor(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	repo := gitTestRepo(t)
	app := &App{}
	if err := os.WriteFile(filepath.Join(repo, "note.md"), []byte("one\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	gitTestCommand(t, repo, "-c", "user.name=Alice", "-c", "user.email=alice@example.com", "commit", "-q", "-m", "alice work")
	if err := os.WriteFile(filepath.Join(repo, "note.md"), []byte("two\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	gitTestCommand(t, repo, "-c", "user.name=Bob", "-c", "user.email=bob@example.com", "commit", "-q", "-m", "bob work")

	filtered, err := app.GitLogFiltered(repo, 20, 0, GitLogFilter{Author: "alice", AuthorOn: true})
	if err != nil || len(filtered) != 1 {
		t.Fatalf("filtered log = %+v, %v", filtered, err)
	}
	if filtered[0].Author != "Alice" {
		t.Errorf("unexpected author: %q", filtered[0].Author)
	}
	message, err := app.GitLogFiltered(repo, 20, 0, GitLogFilter{Message: "bob", MessageOn: true})
	if err != nil || len(message) != 1 || message[0].Subject != "bob work" {
		t.Fatalf("message log = %+v, %v", message, err)
	}
}

func TestGitRepoCreateBranchAndRemoteBranches(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	base := t.TempDir()
	bare := filepath.Join(base, "origin.git")
	gitTestCommand(t, base, "init", "-q", "-b", "main", "--bare", bare)
	repo := filepath.Join(base, "work")
	gitTestCommand(t, base, "clone", "-q", filepath.ToSlash(bare), repo)
	gitTestCommand(t, repo, "config", "user.email", "test@example.com")
	gitTestCommand(t, repo, "config", "user.name", "Test User")
	if err := os.WriteFile(filepath.Join(repo, "note.md"), []byte("one\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	gitTestCommand(t, repo, "commit", "-q", "-m", "first")
	gitTestCommand(t, repo, "push", "-q", "-u", "origin", "main")
	gitTestCommand(t, repo, "checkout", "-qb", "feature")
	gitTestCommand(t, repo, "push", "-q", "-u", "origin", "feature")
	gitTestCommand(t, repo, "checkout", "-q", "main")

	app := &App{}
	snapshot, err := app.GitSnapshot(repo)
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.RemoteBranches) != 2 {
		t.Fatalf("remote branches = %v, want origin/main and origin/feature", snapshot.RemoteBranches)
	}
	if snapshot.DefaultBranch != "origin/main" {
		t.Errorf("default branch = %q, want origin/main", snapshot.DefaultBranch)
	}
	if snapshot.Upstream != "origin/main" {
		t.Errorf("upstream = %q, want origin/main", snapshot.Upstream)
	}

	created, err := app.GitCreateBranch(repo, "from-remote", "origin/feature")
	if err != nil || created.Branch != "from-remote" || created.Upstream != "origin/feature" {
		t.Fatalf("create from remote = %+v, %v", created, err)
	}
	created, err = app.GitCreateBranch(repo, "from-local", "main")
	if err != nil || created.Branch != "from-local" {
		t.Fatalf("create from local = %+v, %v", created, err)
	}
	for _, invalid := range []string{"--upload-pack", "a..b", "bad name", "origin/feature", "a/", "a.lock"} {
		if _, err := app.GitCreateBranch(repo, invalid, "main"); err == nil {
			t.Errorf("invalid branch name %q accepted", invalid)
		}
	}
	if _, err := app.GitCreateBranch(repo, "valid", "--upload-pack"); err == nil {
		t.Error("option-like start point accepted")
	}
}
