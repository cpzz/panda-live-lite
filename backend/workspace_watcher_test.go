package backend

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/fsnotify/fsnotify"
)

func TestWorkspaceChangeFromEvent(t *testing.T) {
	tests := []struct {
		name string
		op   fsnotify.Op
		want string
	}{
		{"create", fsnotify.Create, "add"},
		{"write", fsnotify.Write, "change"},
		{"remove", fsnotify.Remove, "unlink"},
		{"rename", fsnotify.Rename, "unlink"},
		{"chmod", fsnotify.Chmod, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			change := workspaceChangeFromEvent(fsnotify.Event{Name: "/workspace/note.md", Op: tt.op})
			if tt.want == "" {
				if change != nil {
					t.Fatalf("expected no change, got %+v", change)
				}
				return
			}
			if change == nil || change.Type != tt.want {
				t.Fatalf("change = %+v, want type %q", change, tt.want)
			}
			if change.Path != "/workspace/note.md" {
				t.Fatalf("path = %q", change.Path)
			}
		})
	}
}

func TestSkipWorkspacePath(t *testing.T) {
	root := filepath.Join(string(os.PathSeparator), "workspace")
	for _, name := range []string{".git/index", "node_modules/pkg/index.js", "dist/app.js"} {
		if !skipWorkspacePath(filepath.Join(root, name), []string{root}) {
			t.Fatalf("path %s should be ignored", name)
		}
	}
	if skipWorkspacePath(filepath.Join(root, "docs/note.md"), []string{root}) {
		t.Fatal("regular workspace file should not be ignored")
	}
	if skipWorkspacePath(filepath.Join(root, "docs/note.md"), []string{filepath.Join(root, "build")}) {
		t.Fatal("path outside every root should not be filtered here")
	}
}

func TestMergeWorkspaceChangeKeepsAddForRenameInference(t *testing.T) {
	pending := map[string]string{}
	mergeWorkspaceChange(pending, workspaceChange{Path: "/w/new.md", Type: "add"})
	mergeWorkspaceChange(pending, workspaceChange{Path: "/w/new.md", Type: "change"})
	if pending["/w/new.md"] != "add" {
		t.Fatalf("type = %q, want add", pending["/w/new.md"])
	}
	mergeWorkspaceChange(pending, workspaceChange{Path: "/w/new.md", Type: "unlink"})
	mergeWorkspaceChange(pending, workspaceChange{Path: "/w/new.md", Type: "add"})
	if pending["/w/new.md"] != "add" {
		t.Fatalf("type after recreate = %q", pending["/w/new.md"])
	}
	mergeWorkspaceChange(pending, workspaceChange{Path: "/w/old.md", Type: "change"})
	mergeWorkspaceChange(pending, workspaceChange{Path: "/w/old.md", Type: "unlink"})
	if pending["/w/old.md"] != "unlink" {
		t.Fatalf("type = %q, want unlink", pending["/w/old.md"])
	}
}

func TestWorkspaceWatcherEmitsNativeEvents(t *testing.T) {
	root := t.TempDir()
	sub := filepath.Join(root, "docs")
	if err := os.Mkdir(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	native, err := fsnotify.NewWatcher()
	if err != nil {
		t.Fatal(err)
	}
	defer native.Close()
	watched := make(map[string]bool)
	if !addWorkspaceWatchTree(native, root, watched) {
		t.Fatal("no directory watch was added")
	}
	emitted := make(chan workspaceChangeBatch, 8)
	watcher := &workspaceWatcher{
		roots:       []string{root},
		watcher:     native,
		cancel:      make(chan struct{}),
		watchedDirs: watched,
		emit: func(batch workspaceChangeBatch) {
			emitted <- batch
		},
	}
	go watcher.run(NewApp())
	defer watcher.stop()

	target := filepath.Join(sub, "note.md")
	if err := os.WriteFile(target, []byte("one\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	key := workspacePathKey(target)
	if batch := waitForWorkspaceBatch(t, emitted); !hasWorkspaceChange(batch, key, "add") {
		t.Fatalf("create batch = %+v", batch.Changes)
	}

	if err := os.WriteFile(target, []byte("two\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if batch := waitForWorkspaceBatch(t, emitted); !hasWorkspaceChange(batch, key, "change") {
		t.Fatalf("write batch = %+v", batch.Changes)
	}

	if err := os.Remove(target); err != nil {
		t.Fatal(err)
	}
	if batch := waitForWorkspaceBatch(t, emitted); !hasWorkspaceChange(batch, key, "unlink") {
		t.Fatalf("remove batch = %+v", batch.Changes)
	}
}

func waitForWorkspaceBatch(t *testing.T, emitted <-chan workspaceChangeBatch) workspaceChangeBatch {
	t.Helper()
	select {
	case batch := <-emitted:
		return batch
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for workspace event batch")
		return workspaceChangeBatch{}
	}
}

func hasWorkspaceChange(batch workspaceChangeBatch, path, changeType string) bool {
	for _, change := range batch.Changes {
		if change.Path == path && change.Type == changeType {
			return true
		}
	}
	return false
}

func TestWorkspaceWatcherLifecycle(t *testing.T) {
	root := t.TempDir()
	app := NewApp()
	id, err := app.WatchWorkspace([]string{root})
	if err != nil {
		t.Fatal(err)
	}
	if len(app.workspaceWatchers) != 1 {
		t.Fatalf("watchers = %d, want 1", len(app.workspaceWatchers))
	}
	app.UnwatchWorkspace(id)
	app.UnwatchWorkspace(id)
	app.stopWorkspaceWatchers()
	if len(app.workspaceWatchers) != 0 {
		t.Fatalf("remaining watchers = %d, want 0", len(app.workspaceWatchers))
	}
	if _, err := app.WatchWorkspace(nil); err == nil {
		t.Error("WatchWorkspace(nil) should fail")
	}
}
