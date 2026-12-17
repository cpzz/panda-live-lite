package backend

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	workspaceChangedEvent     = "app:workspace-changed"
	workspaceEventBatchWindow = 100 * time.Millisecond
)

// workspaceChange describes one directory or file change.
type workspaceChange struct {
	Path string `json:"path"`
	Type string `json:"type"`
}

// workspaceChangeBatch is the Wails event payload for one event batch.
type workspaceChangeBatch struct {
	Changes []workspaceChange `json:"changes"`
}

// workspaceWatcher subscribes to native filesystem events for every workspace
// root. fsnotify is not recursive, so every visible subdirectory is watched
// explicitly and newly created directories are registered as they appear.
type workspaceWatcher struct {
	id          string
	roots       []string
	watcher     *fsnotify.Watcher
	cancel      chan struct{}
	once        sync.Once
	emit        func(workspaceChangeBatch)
	watchedDirs map[string]bool
}

// WatchWorkspace starts one native-event watcher for all workspace roots.
func (a *App) WatchWorkspace(paths []string) (string, error) {
	roots := cleanWorkspaceRoots(paths)
	if len(roots) == 0 {
		return "", fmt.Errorf("no workspace directories to watch")
	}
	watcher, err := fsnotify.NewWatcher()
	if err != nil {
		return "", err
	}
	watchedDirs := make(map[string]bool)
	added := false
	for _, root := range roots {
		if addWorkspaceWatchTree(watcher, root, watchedDirs) {
			added = true
		}
	}
	if !added {
		_ = watcher.Close()
		return "", fmt.Errorf("cannot watch workspace directories")
	}

	a.mu.Lock()
	a.workspaceWatcherSeq++
	id := fmt.Sprintf("workspace-%d", a.workspaceWatcherSeq)
	observed := &workspaceWatcher{
		id:          id,
		roots:       roots,
		watcher:     watcher,
		cancel:      make(chan struct{}),
		watchedDirs: watchedDirs,
		emit: func(batch workspaceChangeBatch) {
			if a.ctx == nil {
				return
			}
			wailsruntime.EventsEmit(a.ctx, workspaceChangedEvent, batch)
		},
	}
	a.workspaceWatchers[id] = observed
	a.mu.Unlock()

	go observed.run(a)
	return id, nil
}

// UnwatchWorkspace stops one watcher. Unknown ids are ignored so teardown
// stays idempotent when roots change during startup.
func (a *App) UnwatchWorkspace(id string) {
	a.mu.Lock()
	watcher := a.workspaceWatchers[id]
	delete(a.workspaceWatchers, id)
	a.mu.Unlock()
	if watcher != nil {
		watcher.stop()
	}
}

// stopWorkspaceWatchers releases every watcher during shutdown.
func (a *App) stopWorkspaceWatchers() {
	a.mu.Lock()
	watchers := make([]*workspaceWatcher, 0, len(a.workspaceWatchers))
	for id, watcher := range a.workspaceWatchers {
		watchers = append(watchers, watcher)
		delete(a.workspaceWatchers, id)
	}
	a.mu.Unlock()
	for _, watcher := range watchers {
		watcher.stop()
	}
}

func (w *workspaceWatcher) stop() {
	w.once.Do(func() {
		close(w.cancel)
		_ = w.watcher.Close()
	})
}

func (w *workspaceWatcher) run(a *App) {
	pending := make(map[string]string)
	ticker := time.NewTicker(workspaceEventBatchWindow)
	defer ticker.Stop()
	flush := func() {
		if len(pending) == 0 {
			return
		}
		changes := make([]workspaceChange, 0, len(pending))
		for path, changeType := range pending {
			changes = append(changes, workspaceChange{Path: path, Type: changeType})
		}
		sortWorkspaceChanges(changes)
		w.emit(workspaceChangeBatch{Changes: changes})
		pending = make(map[string]string)
	}
	for {
		select {
		case <-w.cancel:
			return
		case event, ok := <-w.watcher.Events:
			if !ok {
				return
			}
			w.processEvent(event, pending)
		case err, ok := <-w.watcher.Errors:
			if !ok {
				return
			}
			if errors.Is(err, fsnotify.ErrEventOverflow) {
				for _, root := range w.roots {
					addWorkspaceWatchTree(w.watcher, root, w.watchedDirs)
				}
				for _, path := range a.watchedDocumentPaths() {
					mergeWorkspaceChange(pending, workspaceChange{Path: workspacePathKey(path), Type: "change"})
				}
			}
		case <-ticker.C:
			flush()
		}
	}
}

func (w *workspaceWatcher) processEvent(event fsnotify.Event, pending map[string]string) {
	if skipWorkspacePath(event.Name, w.roots) {
		return
	}
	change := workspaceChangeFromEvent(event)
	if change == nil {
		return
	}
	mergeWorkspaceChange(pending, *change)
	if change.Type == "add" && isWorkspaceDirectory(event.Name) {
		addWorkspaceWatchTree(w.watcher, event.Name, w.watchedDirs)
	}
	if change.Type == "unlink" && w.watchedDirs[change.Path] {
		removeWorkspaceWatchTree(w.watcher, event.Name, w.watchedDirs)
	}
}

// removeWorkspaceWatchTree drops watches for a deleted or renamed-away
// directory; fsnotify keeps the native handle open until Remove is called.
func removeWorkspaceWatchTree(watcher *fsnotify.Watcher, root string, watched map[string]bool) {
	prefix := workspacePathKey(root)
	for path := range watched {
		if path == prefix || strings.HasPrefix(path, prefix+"/") {
			_ = watcher.Remove(filepath.FromSlash(path))
			delete(watched, path)
		}
	}
}

// mergeWorkspaceChange keeps "add" stable so the renderer can still infer an
// external rename when a create event is immediately followed by writes.
func mergeWorkspaceChange(pending map[string]string, change workspaceChange) {
	current, exists := pending[change.Path]
	switch {
	case !exists:
		pending[change.Path] = change.Type
	case current == "add":
		return
	case current == "unlink" && change.Type != "add":
		return
	default:
		pending[change.Path] = change.Type
	}
}

func workspaceChangeFromEvent(event fsnotify.Event) *workspaceChange {
	if event.Name == "" {
		return nil
	}
	var changeType string
	switch {
	case event.Op&fsnotify.Create != 0:
		changeType = "add"
	case event.Op&fsnotify.Write != 0:
		changeType = "change"
	case event.Op&fsnotify.Remove != 0, event.Op&fsnotify.Rename != 0:
		changeType = "unlink"
	default:
		return nil
	}
	return &workspaceChange{Path: workspacePathKey(event.Name), Type: changeType}
}

func isWorkspaceDirectory(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func cleanWorkspaceRoots(paths []string) []string {
	roots := make([]string, 0, len(paths))
	seen := make(map[string]bool)
	for _, input := range paths {
		absolute, err := filepath.Abs(strings.TrimSpace(input))
		if err != nil {
			continue
		}
		info, err := os.Stat(absolute)
		if err != nil || !info.IsDir() {
			continue
		}
		key := filepath.Clean(absolute)
		if seen[key] {
			continue
		}
		seen[key] = true
		roots = append(roots, key)
	}
	return roots
}

// addWorkspaceWatchTree registers one native watch per visible directory.
// It reports whether at least one directory was registered.
func addWorkspaceWatchTree(watcher *fsnotify.Watcher, root string, watched map[string]bool) bool {
	added := false
	_ = filepath.WalkDir(root, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			if entry != nil && entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !entry.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return filepath.SkipDir
		}
		if rel != "." {
			name := entry.Name()
			if strings.HasPrefix(name, ".") || skipWorkspaceDirectory(name) {
				return filepath.SkipDir
			}
		}
		if err := watcher.Add(path); err == nil {
			added = true
			watched[workspacePathKey(path)] = true
		}
		return nil
	})
	return added
}

// watchedDocumentPaths snapshots the paths behind active document watchers.
func (a *App) watchedDocumentPaths() []string {
	a.mu.Lock()
	defer a.mu.Unlock()
	paths := make([]string, 0, len(a.documentWatchers))
	for _, watcher := range a.documentWatchers {
		paths = append(paths, watcher.path)
	}
	return paths
}

// skipWorkspacePath ignores hidden and generated directories relative to a
// workspace root, so a root named "build" is not mistaken for a build output.
func skipWorkspacePath(path string, roots []string) bool {
	absolute := filepath.FromSlash(workspacePathKey(path))
	for _, root := range roots {
		relative, err := filepath.Rel(root, absolute)
		if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
			continue
		}
		for _, part := range strings.Split(filepath.ToSlash(relative), "/") {
			if part == "" || part == "." {
				continue
			}
			if strings.HasPrefix(part, ".") || skipWorkspaceDirectory(part) {
				return true
			}
		}
		return false
	}
	return false
}

func skipWorkspaceDirectory(name string) bool {
	switch name {
	case "node_modules", "dist", "build", "out", "target", "vendor", "coverage":
		return true
	default:
		return false
	}
}

func sortWorkspaceChanges(changes []workspaceChange) {
	sort.Slice(changes, func(i, j int) bool {
		if changes[i].Path == changes[j].Path {
			return changes[i].Type < changes[j].Type
		}
		return changes[i].Path < changes[j].Path
	})
}

func workspacePathKey(path string) string {
	return filepath.ToSlash(filepath.Clean(path))
}
