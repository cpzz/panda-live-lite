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
