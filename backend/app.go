package backend

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/options"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

const openPathEvent = "app:open-path"

// App is the Wails backend for Panda Live Lite (read-only Markdown viewer).
type App struct {
	ctx              context.Context
	mu               sync.Mutex
	pendingPaths     []string
	documentWatchers map[string]*documentWatcher
	watcherSeq       uint64
}

// NewApp creates a new App application struct.
func NewApp() *App {
	return &App{documentWatchers: map[string]*documentWatcher{}}
}

// startup is called when the app starts. The context is saved so we can call runtime methods.
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.queueOpenPaths(os.Args[1:])
}

// extractMarkdownArgs filters command line arguments down to Markdown files.
func extractMarkdownArgs(args []string) []string {
	paths := make([]string, 0, len(args))
	for _, arg := range args {
		if strings.HasPrefix(arg, "-") || !isMarkdownPath(arg) {
			continue
		}
		absolute, err := filepath.Abs(arg)
		if err != nil {
			continue
		}
		paths = append(paths, absolute)
	}
	return paths
}

// queueOpenPaths stores launch arguments until the renderer asks for them.
func (a *App) queueOpenPaths(args []string) {
	paths := extractMarkdownArgs(args)
	a.mu.Lock()
	a.pendingPaths = append(a.pendingPaths, paths...)
	a.mu.Unlock()
}

// GetPendingOpenPaths returns Markdown paths from the initial launch and clears them.
func (a *App) GetPendingOpenPaths() []string {
	a.mu.Lock()
	defer a.mu.Unlock()
	paths := append([]string{}, a.pendingPaths...)
	a.pendingPaths = nil
	return paths
}

// onSecondInstanceLaunch forwards file arguments from a second launch to the
// running instance, which owns the only visible window.
func (a *App) onSecondInstanceLaunch(data options.SecondInstanceData) {
	paths := extractMarkdownArgs(data.Args)
	if a.ctx == nil || len(paths) == 0 {
		return
	}
	for _, path := range paths {
		wailsruntime.EventsEmit(a.ctx, openPathEvent, map[string]string{"path": path})
	}
	// Wails' WindowShow is dispatched on the main UI thread and already calls
	// SetForegroundWindow/SetFocus. Do not attach to the foreground thread's
	// input queue here: this callback runs on a background goroutine and doing
	// so can terminate the running instance when launched via Explorer.
	if wailsruntime.WindowIsMinimised(a.ctx) {
		wailsruntime.WindowUnminimise(a.ctx)
	}
	wailsruntime.WindowShow(a.ctx)
}

// closeDialogLabels holds the localized strings for the exit confirmation.
type closeDialogLabels struct {
	Title   string
	Message string
	Confirm string
	Cancel  string
}

// closeDialogLabelsForLanguage maps a UI language preference to dialog text.
// "system" and unknown values fall back to Chinese, matching the renderer default.
func closeDialogLabelsForLanguage(language string) closeDialogLabels {
	if language == "en" {
		return closeDialogLabels{
			Title:   "Quit Panda Live Lite",
			Message: "Are you sure you want to quit Panda Live Lite?",
			Confirm: "Yes",
			Cancel:  "No",
		}
	}
	return closeDialogLabels{
		Title:   "退出 Panda Live Lite",
		Message: "确定要退出 Panda Live Lite 吗？",
		Confirm: "是",
		Cancel:  "否",
	}
}

// uiLanguageFromSettings extracts appearance.language from a settings payload.
// Legacy payloads were double-encoded as a JSON string, so one unwrap is allowed.
func uiLanguageFromSettings(data []byte) string {
	var payload struct {
		Appearance struct {
			Language string `json:"language"`
		} `json:"appearance"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		var encoded string
		if err := json.Unmarshal(data, &encoded); err == nil {
			_ = json.Unmarshal([]byte(encoded), &payload)
		}
	}
	if payload.Appearance.Language == "en" {
		return "en"
	}
	return "zh"
}

// currentUILanguage reads the saved language preference, defaulting to Chinese.
func currentUILanguage() string {
	path, err := settingsPath()
	if err != nil {
		return "zh"
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "zh"
	}
	return uiLanguageFromSettings(data)
}

// closeConfirmed reports whether the dialog result means "quit".
// Windows returns "Yes"/"No" regardless of the displayed button text, while
// other platforms return the button label, so both forms are accepted.
func closeConfirmed(result string, labels closeDialogLabels) bool {
	normalized := strings.ToLower(strings.TrimSpace(result))
	return normalized == "yes" || normalized == strings.ToLower(labels.Confirm)
}

// askQuestion shows the native question dialog used for all confirmations.
// The caller supplies the localized title and message; buttons and the safe
// default focus follow the saved UI language.
func askQuestion(ctx context.Context, title, message string) (bool, error) {
	labels := closeDialogLabelsForLanguage(currentUILanguage())
	// Wails maps "no" to MB_DEFBUTTON2 on Windows; keep the safe choice focused.
	defaultButton := "no"
	if labels.Cancel == "No" {
		defaultButton = "No"
	}
	result, err := wailsruntime.MessageDialog(ctx, wailsruntime.MessageDialogOptions{
		Type:          wailsruntime.QuestionDialog,
		Title:         title,
		Message:       message,
		Buttons:       []string{labels.Confirm, labels.Cancel},
		DefaultButton: defaultButton,
		CancelButton:  labels.Cancel,
	})
	if err != nil {
		return false, err
	}
	return closeConfirmed(result, labels), nil
}

// beforeClose is registered as the Wails OnBeforeClose hook. Returning true
// prevents the exit; it covers the window close button, Alt+F4, the taskbar
// menu and the in-app close button (which calls runtime.Quit).
func (a *App) beforeClose(ctx context.Context) bool {
	labels := closeDialogLabelsForLanguage(currentUILanguage())
	confirmed, err := askQuestion(ctx, labels.Title, labels.Message)
	if err != nil {
		return false // a dialog failure must not trap the user in the app
	}
	if !confirmed {
		return true
	}
	a.stopDocumentWatchers()
	return false
}

// ConfirmAction shows the same native dialog as the exit confirmation for an
// in-app action. The renderer supplies the localized title and message; the
// returned error lets the caller fail safe when the dialog cannot be shown.
func (a *App) ConfirmAction(title, message string) (bool, error) {
	return askQuestion(a.ctx, title, message)
}

// DroppedPath is the renderer-facing description of a dropped file or folder.
type DroppedPath struct {
	Path       string `json:"path"`
	IsDir      bool   `json:"isDir"`
	IsMarkdown bool   `json:"isMarkdown"`
}

// ClassifyDroppedPaths stats each dropped path so the renderer can decide
// whether to open a document or add a workspace folder. Invalid paths are
// skipped instead of failing the whole drop. Exposed as a Wails binding so the
// JS-side OnFileDrop callback can resolve paths directly.
func (a *App) ClassifyDroppedPaths(paths []string) []DroppedPath {
	return classifyDroppedPaths(paths)
}

func classifyDroppedPaths(paths []string) []DroppedPath {
	result := make([]DroppedPath, 0, len(paths))
	for _, path := range paths {
		if path == "" {
			continue
		}
		info, err := os.Stat(path)
		if err != nil {
			continue
		}
		result = append(result, DroppedPath{
			Path:       path,
			IsDir:      info.IsDir(),
			IsMarkdown: !info.IsDir() && isMarkdownPath(path),
		})
	}
	return result
}

// markdownExts lists the file extensions accepted by the viewer.
var markdownExts = []string{".md", ".markdown"}

// isMarkdownPath reports whether path carries a Markdown extension.
func isMarkdownPath(path string) bool {
	ext := strings.ToLower(filepath.Ext(path))
	for _, candidate := range markdownExts {
		if ext == candidate {
			return true
		}
	}
	return false
}

// configDir returns the application data directory, creating it on demand.
func configDir() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(base, "Panda Live Lite")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	return dir, nil
}

// settingsPath returns the settings JSON file path under the user config dir.
func settingsPath() (string, error) {
	dir, err := configDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "settings.json"), nil
}

// sessionPath returns the session JSON file path under the user config dir.
func sessionPath() (string, error) {
	dir, err := configDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "session.json"), nil
}

// GetSettings reads persisted settings; returns null when absent or unreadable.
func (a *App) GetSettings() (json.RawMessage, error) {
	path, err := settingsPath()
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	return json.RawMessage(data), nil
}

// SaveSettings persists the settings JSON payload.
func (a *App) SaveSettings(payload json.RawMessage) error {
	if len(payload) == 0 {
		return errors.New("empty settings payload")
	}
	path, err := settingsPath()
	if err != nil {
		return err
	}
	return os.WriteFile(path, payload, 0o644)
}

// GetSession reads the persisted session; returns null when absent or unreadable.
func (a *App) GetSession() (json.RawMessage, error) {
	path, err := sessionPath()
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	return json.RawMessage(data), nil
}

// SaveSession persists the session JSON payload.
func (a *App) SaveSession(payload json.RawMessage) error {
	if len(payload) == 0 {
		return errors.New("empty session payload")
	}
	path, err := sessionPath()
	if err != nil {
		return err
	}
	return os.WriteFile(path, payload, 0o644)
}

// OpenFileDialog shows a native dialog filtered to Markdown files.
// Returns an empty string when the user cancels.
func (a *App) OpenFileDialog() (string, error) {
	return wailsruntime.OpenFileDialog(a.ctx, wailsruntime.OpenDialogOptions{
		Title: "Open Markdown File",
		Filters: []wailsruntime.FileFilter{
			{
				DisplayName: "Markdown (*.md; *.markdown)",
				Pattern:     "*.md;*.markdown",
			},
		},
	})
}

// OpenDirectoryDialog shows a native folder picker for the file-tree root.
// Returns an empty string when the user cancels.
func (a *App) OpenDirectoryDialog() (string, error) {
	return wailsruntime.OpenDirectoryDialog(a.ctx, wailsruntime.OpenDialogOptions{
		Title: "Select Markdown Folder",
	})
}

// ReadTextFile reads a Markdown file as UTF-8 text. No size ceiling is
// imposed; very large files simply take longer to read and render.
func (a *App) ReadTextFile(path string) (string, error) {
	if !isMarkdownPath(path) {
		return "", errors.New("only Markdown files are supported")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return string(data), nil
}

// FileStat carries the metadata shown in the renderer status bar.
type FileStat struct {
	Size       int64 `json:"size"`
	ModifiedAt int64 `json:"modifiedAt"`
}

// StatFile returns the size and modification time of a Markdown file or an
// inline image. Timestamps are Unix milliseconds so the renderer can format
// them locally.
func (a *App) StatFile(path string) (FileStat, error) {
	if !isMarkdownPath(path) && !isImagePath(path) {
		return FileStat{}, errors.New("only Markdown and image files are supported")
	}
	info, err := os.Stat(path)
	if err != nil {
		return FileStat{}, err
	}
	if info.IsDir() {
		return FileStat{}, errors.New("a directory has no file metadata")
	}
	return FileStat{Size: info.Size(), ModifiedAt: info.ModTime().UnixMilli()}, nil
}

// DirectoryEntry describes one item in a directory listing.
type DirectoryEntry struct {
	Name       string `json:"name"`
	Path       string `json:"path"`
	IsDir      bool   `json:"isDir"`
	IsMarkdown bool   `json:"isMarkdown"`
}

// ListMarkdownDirectory lists Markdown files (and subdirectories) under dir.
// Directories are always included so the file tree can navigate; files are
// filtered to Markdown extensions. Hidden entries are skipped.
func (a *App) ListMarkdownDirectory(dir string) ([]DirectoryEntry, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	result := make([]DirectoryEntry, 0, len(entries))
	for _, entry := range entries {
		name := entry.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		isDir := entry.IsDir()
		if !isDir && !isMarkdownPath(name) {
			continue
		}
		result = append(result, DirectoryEntry{
			Name:       name,
			Path:       filepath.Join(dir, name),
			IsDir:      isDir,
			IsMarkdown: !isDir && isMarkdownPath(name),
		})
	}
	return result, nil
}

// GetFileAssociation reports whether .md and .markdown are associated with
// this application for the current Windows user.
func (a *App) GetFileAssociation() (bool, error) {
	return fileAssociationEnabled(newRegistryStore())
}

// SetFileAssociation associates or disassociates Markdown files for the
// current user. Enabling points both extensions at the running executable;
// disabling restores the defaults captured when it was enabled.
func (a *App) SetFileAssociation(enabled bool) error {
	store := newRegistryStore()
	if !enabled {
		return disableFileAssociation(store)
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return enableFileAssociation(store, filepath.Clean(exe))
}

// OpenExternal opens a URL with the system default handler.
// Only http/https/mailto/tel schemes are allowed.
func (a *App) OpenExternal(url string) error {
	if url == "" {
		return errors.New("empty url")
	}
	lower := strings.ToLower(url)
	allowed := strings.HasPrefix(lower, "http://") ||
		strings.HasPrefix(lower, "https://") ||
		strings.HasPrefix(lower, "mailto:") ||
		strings.HasPrefix(lower, "tel:")
	if !allowed {
		return errors.New("unsupported url scheme")
	}
	wailsruntime.BrowserOpenURL(a.ctx, url)
	return nil
}
