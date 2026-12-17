package backend

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	goruntime "runtime"
	"sort"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/options"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	openPathEvent    = "app:open-path"
	unsavedExitEvent = "app:unsaved-exit"
)

// Platform hooks are variables so tests and OS-specific files can replace them.
var (
	openFileDialog      = wailsruntime.OpenFileDialog
	openDirectoryDialog = wailsruntime.OpenDirectoryDialog
	systemLanguage      = detectSystemLanguage
	revealInFileManager = revealInFileManagerOS
)

// App is the Wails backend for Panda Live Lite (Markdown viewer and editor).
type App struct {
	ctx                 context.Context
	mu                  sync.Mutex
	pendingPaths        []string
	documentWatchers    map[string]*documentWatcher
	watcherSeq          uint64
	workspaceWatchers   map[string]*workspaceWatcher
	workspaceWatcherSeq uint64
	htmlPreviews        map[string]*htmlPreviewSession
	unsavedCount        int
	quitPrompting       bool
	quitApproved        bool
}

// NewApp creates a new App application struct.
func NewApp() *App {
	return &App{
		documentWatchers:  map[string]*documentWatcher{},
		workspaceWatchers: map[string]*workspaceWatcher{},
		htmlPreviews:      map[string]*htmlPreviewSession{},
	}
}

// startup is called when the app starts. The context is saved so we can call runtime methods.
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.queueOpenPaths(os.Args[1:])
}

// extractOpenableArgs filters command line arguments down to openable documents.
func extractOpenableArgs(args []string) []string {
	paths := make([]string, 0, len(args))
	for _, arg := range args {
		if strings.HasPrefix(arg, "-") || !isOpenablePath(arg) {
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
	paths := extractOpenableArgs(args)
	a.mu.Lock()
	a.pendingPaths = append(a.pendingPaths, paths...)
	a.mu.Unlock()
}

// GetPendingOpenPaths returns editable paths from the initial launch and clears them.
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
	paths := extractOpenableArgs(data.Args)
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
	switch payload.Appearance.Language {
	case "en", "system":
		return payload.Appearance.Language
	default:
		return "zh"
	}
}

// currentUILanguage resolves the saved preference to a concrete locale.
// "system" follows the OS UI language; any unreadable setting defaults to Chinese.
func currentUILanguage() string {
	path, err := settingsPath()
	if err != nil {
		return "zh"
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "zh"
	}
	preference := uiLanguageFromSettings(data)
	if preference != "system" {
		return preference
	}
	if strings.HasPrefix(strings.ToLower(systemLanguage()), "zh") {
		return "zh"
	}
	return "en"
}

// localizedDialogTitle picks the title matching the current UI language.
func localizedDialogTitle(zh, en string) string {
	if currentUILanguage() == "en" {
		return en
	}
	return zh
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
	a.mu.Lock()
	approved := a.quitApproved
	prompting := a.quitPrompting
	unsaved := a.unsavedCount
	a.mu.Unlock()

	if approved {
		a.stopDocumentWatchers()
		a.stopWorkspaceWatchers()
		a.closeAllHtmlPreviews()
		return false
	}
	if prompting {
		return true // a prompt is already open; do not stack dialogs
	}
	// Every exit confirmation is drawn by the renderer so its typography and
	// icon match the rest of the app. Veto this first close and ask once; the
	// renderer saves/discards as needed, then approves or cancels the quit.
	if a.ctx == nil {
		return false // no way to reach the renderer: never trap the user in the app
	}
	a.mu.Lock()
	a.quitPrompting = true
	a.mu.Unlock()
	wailsruntime.EventsEmit(a.ctx, unsavedExitEvent, map[string]int{"count": unsaved})
	return true
}

// SetUnsavedCount tells the backend how many documents need a save decision
// before exit. The renderer updates it whenever a document's dirty state changes.
func (a *App) SetUnsavedCount(count int) {
	if count < 0 {
		count = 0
	}
	a.mu.Lock()
	a.unsavedCount = count
	a.mu.Unlock()
}

// CancelQuit clears a pending unsaved-document prompt without exiting.
func (a *App) CancelQuit() {
	a.mu.Lock()
	a.quitPrompting = false
	a.mu.Unlock()
}

// ApproveQuit resumes an exit vetoed for unsaved documents and quits the app.
func (a *App) ApproveQuit() {
	a.mu.Lock()
	a.quitApproved = true
	a.quitPrompting = false
	a.mu.Unlock()
	if a.ctx != nil {
		wailsruntime.Quit(a.ctx)
	}
}

// ConfirmAction shows the same native dialog as the exit confirmation for an
// in-app action. The renderer supplies the localized title and message; the
// returned error lets the caller fail safe when the dialog cannot be shown.
func (a *App) ConfirmAction(title, message string) (bool, error) {
	return askQuestion(a.ctx, title, message)
}

// normalizeChoiceButtons validates caller-supplied dialog buttons and picks
// the last button as both cancel and safe fallback default.
func normalizeChoiceButtons(buttons []string, defaultButton string) ([]string, string, error) {
	if len(buttons) < 2 || len(buttons) > 4 {
		return nil, "", errors.New("a confirmation needs two to four buttons")
	}
	clean := make([]string, 0, len(buttons))
	seen := make(map[string]bool, len(buttons))
	for _, button := range buttons {
		label := strings.TrimSpace(button)
		if label == "" || seen[label] {
			return nil, "", errors.New("confirmation buttons must be non-empty and unique")
		}
		seen[label] = true
		clean = append(clean, label)
	}
	if !seen[defaultButton] {
		defaultButton = clean[len(clean)-1]
	}
	return clean, defaultButton, nil
}

// choiceDialog is the platform-specific native implementation. It is a variable
// so unit tests can replace it without opening a real dialog.
var choiceDialog = showChoiceDialog

// mapMessageDialogResult converts Wails' Windows Yes/No/Cancel result to the
// caller's button label. Other platforms already return the label itself.
func mapMessageDialogResult(result string, buttons []string) string {
	for _, button := range buttons {
		if strings.EqualFold(strings.TrimSpace(result), button) {
			return button
		}
	}
	switch strings.ToLower(strings.TrimSpace(result)) {
	case "yes", "ok":
		return buttons[0]
	case "no":
		if len(buttons) > 1 {
			return buttons[1]
		}
	case "cancel":
		return buttons[len(buttons)-1]
	}
	return ""
}

// ConfirmChoice shows a native question dialog with caller-supplied button
// labels and returns the selected label. An empty result means the dialog could
// not be shown; the renderer must treat that as the safe choice.
func (a *App) ConfirmChoice(title, message string, buttons []string, defaultButton string) (string, error) {
	if a.ctx == nil {
		return "", errors.New("application context is not ready")
	}
	clean, defaultButton, err := normalizeChoiceButtons(buttons, defaultButton)
	if err != nil {
		return "", err
	}
	return choiceDialog(a.ctx, title, message, clean, defaultButton)
}

// DroppedPath is the renderer-facing description of a dropped file or folder.
type DroppedPath struct {
	Path       string `json:"path"`
	IsDir      bool   `json:"isDir"`
	IsEditable bool   `json:"isEditable"`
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
			IsEditable: !info.IsDir() && isOpenablePath(path),
		})
	}
	return result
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

// shikiFilePattern builds one native dialog pattern for every supported extension.
func shikiFilePattern() string {
	patterns := make([]string, 0, len(shikiExtensionLanguages))
	for extension := range shikiExtensionLanguages {
		patterns = append(patterns, "*."+extension)
	}
	sort.Strings(patterns)
	return strings.Join(patterns, ";")
}

// bitmapFilePattern builds the native dialog pattern for binary image files.
func bitmapFilePattern() string {
	patterns := make([]string, 0, len(bitmapExtMIME))
	for extension := range bitmapExtMIME {
		patterns = append(patterns, "*."+extension)
	}
	sort.Strings(patterns)
	return strings.Join(patterns, ";")
}

// OpenFileDialog shows a native dialog filtered to supported documents.
// Returns an empty string when the user cancels.
func (a *App) OpenFileDialog() (string, error) {
	return openFileDialog(a.ctx, wailsruntime.OpenDialogOptions{
		Title: localizedDialogTitle("打开文件", "Open file"),
		Filters: []wailsruntime.FileFilter{
			{
				DisplayName: "Supported text files",
				Pattern:     shikiFilePattern(),
			},
			{
				DisplayName: "Image files",
				Pattern:     bitmapFilePattern(),
			},
		},
	})
}

// SelectGitExecutable shows a native file picker for the Git command path.
// Returns an empty string when the user cancels.
func (a *App) SelectGitExecutable() (string, error) {
	filters := []wailsruntime.FileFilter{{DisplayName: "All files", Pattern: "*"}}
	if goruntime.GOOS == "windows" {
		filters = []wailsruntime.FileFilter{
			{DisplayName: "Executable files (*.exe)", Pattern: "*.exe"},
			{DisplayName: "All files", Pattern: "*.*"},
		}
	}
	return openFileDialog(a.ctx, wailsruntime.OpenDialogOptions{
		Title:   localizedDialogTitle("选择 Git 可执行文件", "Select Git executable"),
		Filters: filters,
	})
}

// OpenDirectoryDialog shows a native folder picker for the file-tree root.
// Returns an empty string when the user cancels.
func (a *App) OpenDirectoryDialog() (string, error) {
	return openDirectoryDialog(a.ctx, wailsruntime.OpenDialogOptions{
		Title: localizedDialogTitle("选择文件夹", "Select folder"),
	})
}

// ReadTextFile reads a Shiki-supported text file as UTF-8. No size ceiling is
// imposed; very large files simply take longer to read and render.
func (a *App) ReadTextFile(path string) (string, error) {
	if !isShikiPath(path) {
		return "", errors.New("only Shiki-supported text files are supported")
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

// StatFile returns the size and modification time of an editable text file or
// an inline image. Timestamps are Unix milliseconds so the renderer can format
// them locally.
func (a *App) StatFile(path string) (FileStat, error) {
	if !isEditableTextPath(path) && !isImagePath(path) {
		return FileStat{}, errors.New("only supported text and image files are supported")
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
	IsEditable bool   `json:"isEditable"`
}

// ListMarkdownDirectory lists openable files (and subdirectories) under dir.
// Directories are always included so the file tree can navigate; files with
// unknown or missing extensions are treated as plain text. Hidden entries are
// skipped.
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
		if !isDir && !isOpenablePath(name) {
			continue
		}
		result = append(result, DirectoryEntry{
			Name:       name,
			Path:       filepath.Join(dir, name),
			IsDir:      isDir,
			IsEditable: !isDir && isOpenablePath(name),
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

// RevealInFileManager opens a file or directory in the system file manager.
func (a *App) RevealInFileManager(path string) error {
	if strings.TrimSpace(path) == "" {
		return errors.New("empty path")
	}
	return revealInFileManager(path)
}
