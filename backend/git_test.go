package backend

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func gitTestCommand(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_CONFIG_NOSYSTEM=1", "GIT_TERMINAL_PROMPT=0")
	if runtime.GOOS == "windows" {
		cmd.Env = append(cmd.Env, "HOME="+os.TempDir())
	}
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v failed: %v: %s", args, err, out)
	}
	return string(out)
}

func gitTestRepo(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	gitTestCommand(t, dir, "init", "-q")
	gitTestCommand(t, dir, "config", "user.email", "test@example.com")
	gitTestCommand(t, dir, "config", "user.name", "Test User")
	gitTestCommand(t, dir, "config", "core.autocrlf", "false")
	return dir
}

func TestParseGitCommand(t *testing.T) {
	tests := []struct {
		line   string
		name   string
		prefix []string
	}{
		{"", "git", nil},
		{"  git  ", "git", nil},
		{`wsl git`, "wsl", []string{"git"}},
		{`wsl -d Ubuntu git`, "wsl", []string{"-d", "Ubuntu", "git"}},
		{`"C:\Program Files\Git\cmd\git.exe"`, `C:\Program Files\Git\cmd\git.exe`, nil},
	}
	for _, item := range tests {
		parsed := parseGitCommand(item.line)
		if parsed.name != item.name || strings.Join(parsed.prefix, "|") != strings.Join(item.prefix, "|") {
			t.Errorf("parseGitCommand(%q) = %q %v, want %q %v", item.line, parsed.name, parsed.prefix, item.name, item.prefix)
		}
	}
}

func TestParseGitLog(t *testing.T) {
	data := []byte("aaa\x1faa\x1fsubject\x1fAuthor\x1f2026-01-01T00:00:00+08:00\x1fbody\x1ebbb\x1fbb\x1fnext\x1fAuthor\x1f2026-01-02T00:00:00+08:00\x1f\x1e")
	commits := parseGitLog(data)
	if len(commits) != 2 {
		t.Fatalf("parsed %d commits, want 2", len(commits))
	}
	if commits[0].Hash != "aaa" || commits[0].ShortHash != "aa" || commits[0].Subject != "subject" {
		t.Errorf("unexpected first commit: %+v", commits[0])
	}
	if commits[0].Body != "body" || commits[1].Date != "2026-01-02T00:00:00+08:00" {
		t.Errorf("unexpected commit fields: %+v", commits)
	}
}

func TestGitTextReadsHeadIndexAndWorktree(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	repo := gitTestRepo(t)
	path := filepath.Join(repo, "note.md")
	if err := os.WriteFile(path, []byte("first\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	gitTestCommand(t, repo, "commit", "-q", "-m", "first")
	if err := os.WriteFile(path, []byte("second\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	if err := os.WriteFile(path, []byte("third\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := &App{}
	tests := []struct {
		side string
		want string
	}{
		{"head", "first\n"},
		{"index", "second\n"},
		{"worktree", "third\n"},
	}
	for _, item := range tests {
		result, err := app.GitText(path, item.side, "")
		if err != nil {
			t.Fatalf("GitText(%s) failed: %v", item.side, err)
		}
		if !result.InRepo || result.Text == nil || *result.Text != item.want {
			t.Errorf("GitText(%s) = %+v, want text %q", item.side, result, item.want)
		}
	}
}

func TestGitTextReportsRepoAndReferenceStates(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	repo := gitTestRepo(t)
	path := filepath.Join(repo, "note.md")
	if err := os.WriteFile(path, []byte("first\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "add", "note.md")
	gitTestCommand(t, repo, "commit", "-q", "-m", "first")

	app := &App{}
	head, err := app.GitText(path, "commit", "HEAD~9")
	if err != nil {
		t.Fatal(err)
	}
	if head.Reason != "invalid-ref" {
		t.Errorf("invalid ref reason = %q", head.Reason)
	}
	good, err := app.GitText(path, "commit", "HEAD")
	if err != nil || good.Text == nil || *good.Text != "first\n" {
		t.Errorf("GitText(commit HEAD) = %+v, %v", good, err)
	}

	emptyDir := t.TempDir()
	outside, err := app.GitText(filepath.Join(emptyDir, "missing.md"), "head", "")
	if err != nil {
		t.Fatal(err)
	}
	if outside.InRepo {
		t.Errorf("non-repo file reported inRepo = true")
	}
}

func TestGitFileLogFollowsFile(t *testing.T) {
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
	if err := os.WriteFile(path, []byte("second\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitTestCommand(t, repo, "commit", "-q", "-am", "second commit")

	commits, err := (&App{}).GitFileLog(path, 20, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(commits) != 2 {
		t.Fatalf("got %d commits, want 2", len(commits))
	}
	if commits[0].Subject != "second commit" || commits[1].Subject != "first commit" {
		t.Errorf("unexpected commit subjects: %+v", commits)
	}

	page, err := (&App{}).GitFileLog(path, 1, 1)
	if err != nil || len(page) != 1 || page[0].Subject != "first commit" {
		t.Errorf("paged log = %+v, %v", page, err)
	}
}
