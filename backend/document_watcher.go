package backend

import (
	"fmt"
	"os"
	"path/filepath"
	goruntime "runtime"
	"strings"
	"sync"
	"time"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

const documentChangedEvent = "app:document-changed"

const documentWatcherInterval = 500 * time.Millisecond

// documentChange is pushed to the renderer when a watched file is written,
// created again after being missing, or deleted/renamed away.
type documentChange struct {
	Path string `json:"path"`
	Type string `json:"type"`
}

// documentWatcher polls one open document's modification signature. Polling
// mirrors panda-live's Wails host and avoids native watcher dependencies.
type documentWatcher struct {
	id        string
	path      string
	cancel    chan struct{}
	once      sync.Once
	signature string
}

// WatchDocument starts polling an editable text file and returns a stable watcher id.
// Calling it twice for the same file returns the existing watcher, so the
// renderer never needs to deduplicate backend watchers itself.
func (a *App) WatchDocument(path string) (string, error) {
	absolute, err := filepath.Abs(strings.TrimSpace(path))
	if err != nil {
		return "", err
	}
	if !isEditableTextPath(absolute) {
		return "", fmt.Errorf("only supported text files can be watched")
	}

	a.mu.Lock()
	for id, watcher := range a.documentWatchers {
		if sameDocumentPath(watcher.path, absolute) {
			a.mu.Unlock()
			return id, nil
		}
	}
	a.watcherSeq++
	id := fmt.Sprintf("watch-%d", a.watcherSeq)
	watcher := &documentWatcher{
		id:        id,
		path:      absolute,
		cancel:    make(chan struct{}),
		signature: documentSignature(absolute),
	}
	a.documentWatchers[id] = watcher
	a.mu.Unlock()

	go watcher.run(a)
	return id, nil
}

// UnwatchDocument stops one watcher. Unknown ids are ignored so teardown is
// idempotent when a tab was closed before the binding call returned.
func (a *App) UnwatchDocument(id string) {
	a.mu.Lock()
	watcher := a.documentWatchers[id]
	delete(a.documentWatchers, id)
	a.mu.Unlock()
	if watcher != nil {
		watcher.stop()
	}
}

// stopDocumentWatchers releases every watcher during application shutdown.
func (a *App) stopDocumentWatchers() {
	a.mu.Lock()
	watchers := make([]*documentWatcher, 0, len(a.documentWatchers))
	for id, watcher := range a.documentWatchers {
		watchers = append(watchers, watcher)
		delete(a.documentWatchers, id)
	}
	a.mu.Unlock()
	for _, watcher := range watchers {
		watcher.stop()
	}
}

func (w *documentWatcher) stop() {
	w.once.Do(func() { close(w.cancel) })
}

func (w *documentWatcher) run(a *App) {
	ticker := time.NewTicker(documentWatcherInterval)
	defer ticker.Stop()
	for {
		select {
		case <-w.cancel:
			return
		case <-ticker.C:
			change := w.poll()
			if change == nil || a.ctx == nil {
				continue
			}
			wailsruntime.EventsEmit(a.ctx, documentChangedEvent, *change)
		}
	}
}

// poll returns a change when the file signature differs from the last sample.
// A missing file is reported once; recreating it is reported as "add".
func (w *documentWatcher) poll() *documentChange {
	signature := documentSignature(w.path)
	if signature == "" {
		if w.signature == "" {
			return nil
		}
		w.signature = ""
		return &documentChange{Path: filepath.ToSlash(w.path), Type: "unlink"}
	}

	changeType := "change"
	if w.signature == "" {
		changeType = "add"
	} else if w.signature == signature {
		return nil
	}
	w.signature = signature
	return &documentChange{Path: filepath.ToSlash(w.path), Type: changeType}
}

// documentSignature combines modification time and size, matching panda-live's
// polling definition. An empty string means the file is missing or unreadable.
func documentSignature(path string) string {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return ""
	}
	return fmt.Sprintf("%d:%d", info.ModTime().UnixNano(), info.Size())
}

func sameDocumentPath(left, right string) bool {
	left = filepath.Clean(left)
	right = filepath.Clean(right)
	if goruntime.GOOS == "windows" {
		return strings.EqualFold(left, right)
	}
	return left == right
}
