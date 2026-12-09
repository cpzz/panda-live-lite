package backend

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDocumentWatcherPollReportsWriteDeleteAndSteadyState(t *testing.T) {
	path := filepath.Join(t.TempDir(), "note.md")
	if err := os.WriteFile(path, []byte("# one\n"), 0o644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	if err := os.Chtimes(path, time.Unix(1, 0), time.Unix(1, 0)); err != nil {
		t.Fatalf("Chtimes() error = %v", err)
	}

	watcher := &documentWatcher{path: path, signature: documentSignature(path)}
	if change := watcher.poll(); change != nil {
		t.Fatalf("poll() on unchanged file = %+v, want nil", change)
	}

	if err := os.WriteFile(path, []byte("# two different\n"), 0o644); err != nil {
		t.Fatalf("WriteFile() second error = %v", err)
	}
	if err := os.Chtimes(path, time.Unix(2, 0), time.Unix(2, 0)); err != nil {
		t.Fatalf("Chtimes() second error = %v", err)
	}
	change := watcher.poll()
	if change == nil || change.Type != "change" || change.Path == "" {
		t.Fatalf("poll() after write = %+v, want change with path", change)
	}
	if change := watcher.poll(); change != nil {
		t.Fatalf("poll() repeated = %+v, want nil", change)
	}

	if err := os.Remove(path); err != nil {
		t.Fatalf("Remove() error = %v", err)
	}
	change = watcher.poll()
	if change == nil || change.Type != "unlink" {
		t.Fatalf("poll() after delete = %+v, want unlink", change)
	}
	if change := watcher.poll(); change != nil {
		t.Fatalf("poll() repeated after delete = %+v, want nil", change)
	}
}

func TestDocumentWatcherPollReportsRecreationAsAdd(t *testing.T) {
	path := filepath.Join(t.TempDir(), "new.md")
	watcher := &documentWatcher{path: path, signature: documentSignature(path)}
	if change := watcher.poll(); change != nil {
		t.Fatalf("poll() on missing file = %+v, want nil", change)
	}

	if err := os.WriteFile(path, []byte("# new\n"), 0o644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	change := watcher.poll()
	if change == nil || change.Type != "add" {
		t.Fatalf("poll() after recreation = %+v, want add", change)
	}
}

func TestWatchDocumentReusesWatcherForEquivalentPaths(t *testing.T) {
	app := NewApp()
	path := filepath.Join(t.TempDir(), "note.md")
	if err := os.WriteFile(path, []byte("# one\n"), 0o644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	first, err := app.WatchDocument(path)
	if err != nil {
		t.Fatalf("WatchDocument() error = %v", err)
	}
	second, err := app.WatchDocument(filepath.ToSlash(path))
	if err != nil {
		t.Fatalf("WatchDocument(slash) error = %v", err)
	}
	if first != second {
		t.Fatalf("WatchDocument() ids = %q, %q, want one shared watcher", first, second)
	}

	app.stopDocumentWatchers()
	app.UnwatchDocument(first) // teardown stays idempotent
	if len(app.documentWatchers) != 0 {
		t.Fatalf("remaining watchers = %d, want 0", len(app.documentWatchers))
	}
}

func TestWatchDocumentRejectsUnsupportedFile(t *testing.T) {
	app := NewApp()
	if _, err := app.WatchDocument(filepath.Join(t.TempDir(), "payload.exe")); err == nil {
		t.Fatal("WatchDocument() expected an error for an unsupported file")
	}
}

func TestWatchDocumentAcceptsShikiLanguage(t *testing.T) {
	app := NewApp()
	id, err := app.WatchDocument(filepath.Join(t.TempDir(), "main.ts"))
	if err != nil {
		t.Fatalf("WatchDocument() error = %v", err)
	}
	app.UnwatchDocument(id)
}
