package backend

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRenamePathRenamesFileAndReturnsNewPath(t *testing.T) {
	dir := t.TempDir()
	old := filepath.Join(dir, "old.md")
	if err := os.WriteFile(old, []byte("# note"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := &App{}
	got, err := app.RenamePath(old, "new.md")
	if err != nil {
		t.Fatalf("RenamePath: %v", err)
	}
	want := filepath.Join(dir, "new.md")
	if got != want {
		t.Fatalf("path = %q, want %q", got, want)
	}
	if _, err := os.Stat(old); !os.IsNotExist(err) {
		t.Fatalf("old path still exists: %v", err)
	}
	content, err := os.ReadFile(want)
	if err != nil || string(content) != "# note" {
		t.Fatalf("renamed content = %q, err = %v", content, err)
	}
}

func TestRenamePathRenamesDirectoryWithContents(t *testing.T) {
	dir := t.TempDir()
	old := filepath.Join(dir, "docs")
	if err := os.Mkdir(old, 0o755); err != nil {
		t.Fatal(err)
	}
	child := filepath.Join(old, "a.md")
	if err := os.WriteFile(child, []byte("a"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := &App{}
	got, err := app.RenamePath(old, "notes")
	if err != nil {
		t.Fatalf("RenamePath: %v", err)
	}
	if want := filepath.Join(dir, "notes"); got != want {
		t.Fatalf("path = %q, want %q", got, want)
	}
	if _, err := os.Stat(filepath.Join(dir, "notes", "a.md")); err != nil {
		t.Fatalf("child missing after rename: %v", err)
	}
}

func TestRenamePathRejectsExistingTargetWithoutClobbering(t *testing.T) {
	dir := t.TempDir()
	old := filepath.Join(dir, "a.md")
	existing := filepath.Join(dir, "b.md")
	if err := os.WriteFile(old, []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(existing, []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := &App{}
	_, err := app.RenamePath(old, "b.md")
	if err == nil || !strings.HasPrefix(err.Error(), renameFileExistsPrefix) {
		t.Fatalf("expected E_FILE_EXISTS, got %v", err)
	}
	content, _ := os.ReadFile(existing)
	if string(content) != "keep" {
		t.Fatalf("target was clobbered: %q", content)
	}
	if _, err := os.Stat(old); err != nil {
		t.Fatalf("source removed on conflict: %v", err)
	}
}

func TestRenamePathRejectsInvalidNames(t *testing.T) {
	dir := t.TempDir()
	old := filepath.Join(dir, "a.md")
	if err := os.WriteFile(old, []byte("a"), 0o644); err != nil {
		t.Fatal(err)
	}
	app := &App{}
	for _, name := range []string{"", ".", "..", `sub/name`, `sub\name`, "a:b", "a?b", " a", "a "} {
		if _, err := app.RenamePath(old, name); err == nil {
			t.Fatalf("expected error for name %q", name)
		}
	}
}

func TestRenamePathSameNameIsNoOp(t *testing.T) {
	dir := t.TempDir()
	old := filepath.Join(dir, "a.md")
	if err := os.WriteFile(old, []byte("a"), 0o644); err != nil {
		t.Fatal(err)
	}
	app := &App{}
	got, err := app.RenamePath(old, "a.md")
	if err != nil || got != old {
		t.Fatalf("same-name rename = %q, %v", got, err)
	}
}

func TestRenamePathCaseOnlyChange(t *testing.T) {
	dir := t.TempDir()
	old := filepath.Join(dir, "readme.md")
	if err := os.WriteFile(old, []byte("a"), 0o644); err != nil {
		t.Fatal(err)
	}
	app := &App{}
	got, err := app.RenamePath(old, "README.md")
	if err != nil {
		t.Fatalf("case-only rename: %v", err)
	}
	if filepath.Base(got) != "README.md" {
		t.Fatalf("path = %q", got)
	}
	content, err := os.ReadFile(got)
	if err != nil || string(content) != "a" {
		t.Fatalf("content after case rename = %q, %v", content, err)
	}
}
