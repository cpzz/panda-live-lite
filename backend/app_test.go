package backend

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

func writeTestFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write test file %q: %v", path, err)
	}
}

func TestReadTextFileAcceptsShikiSupportedFiles(t *testing.T) {
	dir := t.TempDir()
	content := "sample text\n"
	for _, name := range []string{"readme.md", "guide.markdown", "NOTES.MD", "main.ts", "data.json", "style.css", "notes.txt"} {
		path := filepath.Join(dir, name)
		writeTestFile(t, path, content)
		got, err := NewApp().ReadTextFile(path)
		if err != nil {
			t.Errorf("ReadTextFile(%q) error = %v", name, err)
			continue
		}
		if got != content {
			t.Errorf("ReadTextFile(%q) = %q, want %q", name, got, content)
		}
	}
}

func TestReadTextFileRejectsUnsupportedFiles(t *testing.T) {
	dir := t.TempDir()
	cases := []struct {
		name    string
		content string
	}{
		{name: "payload.exe", content: "MZ"},
		{name: "report.pdf", content: "%PDF-1.7"},
		{name: "script", content: "#!/usr/bin/env node\n"},
		{name: "no-extension", content: "plain text\n"},
	}
	for _, tc := range cases {
		path := filepath.Join(dir, tc.name)
		writeTestFile(t, path, tc.content)
		if _, err := NewApp().ReadTextFile(path); err == nil {
			t.Errorf("ReadTextFile(%q) expected error for unsupported file", tc.name)
		} else if !strings.Contains(err.Error(), "only Shiki-supported text files are supported") {
			t.Errorf("ReadTextFile(%q) error = %q, want Shiki-only message", tc.name, err.Error())
		}
	}
}

func TestReadTextFileDoesNotModifySource(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	content := "# Unchanged\n"
	writeTestFile(t, path, content)

	before, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat before read: %v", err)
	}
	if _, err := NewApp().ReadTextFile(path); err != nil {
		t.Fatalf("ReadTextFile() error = %v", err)
	}
	after, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat after read: %v", err)
	}
	if !before.ModTime().Equal(after.ModTime()) || before.Size() != after.Size() {
		t.Errorf("read modified the source file: before=%v/%d, after=%v/%d",
			before.ModTime(), before.Size(), after.ModTime(), after.Size())
	}
}

func TestReadTextFileHasNoSizeLimit(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "large.md")
	const largeSize = 33 * 1024 * 1024 // verify large files are not rejected

	file, err := os.Create(path)
	if err != nil {
		t.Fatalf("create large file: %v", err)
	}
	if err := file.Truncate(largeSize); err != nil {
		t.Fatalf("truncate large file: %v", err)
	}
	if err := file.Close(); err != nil {
		t.Fatalf("close large file: %v", err)
	}

	got, err := NewApp().ReadTextFile(path)
	if err != nil {
		t.Fatalf("ReadTextFile(large file) error = %v", err)
	}
	if len(got) != largeSize {
		t.Errorf("ReadTextFile(large file) length = %d, want %d", len(got), largeSize)
	}
}

func TestListMarkdownDirectoryFiltersFiles(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "readme.md"), "# Readme\n")
	writeTestFile(t, filepath.Join(dir, "guide.markdown"), "# Guide\n")
	writeTestFile(t, filepath.Join(dir, "notes.txt"), "plain text\n")
	writeTestFile(t, filepath.Join(dir, ".hidden.md"), "# Hidden\n")
	if err := os.Mkdir(filepath.Join(dir, "docs"), 0o755); err != nil {
		t.Fatalf("create docs dir: %v", err)
	}
	if err := os.Mkdir(filepath.Join(dir, ".git"), 0o755); err != nil {
		t.Fatalf("create .git dir: %v", err)
	}

	entries, err := NewApp().ListMarkdownDirectory(dir)
	if err != nil {
		t.Fatalf("ListMarkdownDirectory() error = %v", err)
	}
	byName := make(map[string]DirectoryEntry, len(entries))
	for _, entry := range entries {
		byName[entry.Name] = entry
	}
	if len(entries) != 4 {
		t.Fatalf("ListMarkdownDirectory() returned %d entries, want 4: %+v", len(entries), entries)
	}
	for _, name := range []string{"readme.md", "guide.markdown", "notes.txt"} {
		entry, ok := byName[name]
		if !ok {
			t.Errorf("missing editable file %q", name)
			continue
		}
		if entry.IsDir || !entry.IsEditable {
			t.Errorf("entry %q = dir:%v editable:%v, want file with editable:true", name, entry.IsDir, entry.IsEditable)
		}
	}
	docs, ok := byName["docs"]
	if !ok || !docs.IsDir || docs.IsEditable {
		t.Errorf("docs entry = %+v, want directory with editable:false", docs)
	}
	for _, name := range []string{".hidden.md", ".git"} {
		if _, ok := byName[name]; ok {
			t.Errorf("unexpected entry %q in listing", name)
		}
	}
}

func TestStatFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	content := "# Metadata\n"
	writeTestFile(t, path, content)

	stat, err := NewApp().StatFile(path)
	if err != nil {
		t.Fatalf("StatFile(%q) error = %v", path, err)
	}
	if stat.Size != int64(len(content)) {
		t.Errorf("StatFile() size = %d, want %d", stat.Size, len(content))
	}
	if stat.ModifiedAt <= 0 {
		t.Errorf("StatFile() modifiedAt = %d, want positive Unix milliseconds", stat.ModifiedAt)
	}

	if _, err := NewApp().StatFile(filepath.Join(dir, "payload.exe")); err == nil {
		t.Error("StatFile() expected error for an unsupported file")
	}
	if _, err := NewApp().StatFile(dir); err == nil {
		t.Error("StatFile() expected error for a directory")
	}
	if _, err := NewApp().StatFile(filepath.Join(dir, "missing.md")); err == nil {
		t.Error("StatFile() expected error for a missing file")
	}
}

func TestSettingsPersistence(t *testing.T) {
	configDir := t.TempDir()
	if runtime.GOOS == "windows" {
		t.Setenv("APPDATA", configDir)
	} else {
		t.Setenv("XDG_CONFIG_HOME", configDir)
	}

	app := NewApp()
	raw, err := app.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings() before save error = %v", err)
	}
	if raw != nil {
		t.Fatalf("GetSettings() before save = %s, want nil", string(raw))
	}

	payload := json.RawMessage(`{"schemaVersion":1,"appearance":{"theme":"dark"},"math":{"singleDollar":false}}`)
	if err := app.SaveSettings(payload); err != nil {
		t.Fatalf("SaveSettings() error = %v", err)
	}
	raw, err = app.GetSettings()
	if err != nil {
		t.Fatalf("GetSettings() after save error = %v", err)
	}
	if string(raw) != string(payload) {
		t.Errorf("GetSettings() = %s, want %s", string(raw), string(payload))
	}
	if err := app.SaveSettings(nil); err == nil {
		t.Error("SaveSettings(nil) expected error for empty payload")
	}
}

func TestSessionPersistence(t *testing.T) {
	configDir := t.TempDir()
	if runtime.GOOS == "windows" {
		t.Setenv("APPDATA", configDir)
	} else {
		t.Setenv("XDG_CONFIG_HOME", configDir)
	}

	app := NewApp()
	raw, err := app.GetSession()
	if err != nil {
		t.Fatalf("GetSession() before save error = %v", err)
	}
	if raw != nil {
		t.Fatalf("GetSession() before save = %s, want nil", string(raw))
	}

	payload := json.RawMessage(`{"rootPaths":["C:\\docs"],"documents":[{"path":"C:\\docs\\a.md","name":"a.md","locked":true,"lockOrder":1}],"activePath":"C:\\docs\\a.md"}`)
	if err := app.SaveSession(payload); err != nil {
		t.Fatalf("SaveSession() error = %v", err)
	}
	raw, err = app.GetSession()
	if err != nil {
		t.Fatalf("GetSession() after save error = %v", err)
	}
	if string(raw) != string(payload) {
		t.Errorf("GetSession() = %s, want %s", string(raw), string(payload))
	}
	if err := app.SaveSession(nil); err == nil {
		t.Error("SaveSession(nil) expected error for empty payload")
	}
	if _, err := os.Stat(filepath.Join(configDir, "Panda Live Lite", "session.json")); err != nil {
		t.Errorf("session.json not found in config dir: %v", err)
	}
}

func TestClassifyDroppedPaths(t *testing.T) {
	dir := t.TempDir()
	mdPath := filepath.Join(dir, "readme.md")
	txtPath := filepath.Join(dir, "notes.txt")
	writeTestFile(t, mdPath, "# Title\n")
	writeTestFile(t, txtPath, "plain\n")
	missing := filepath.Join(dir, "missing.md")

	got := classifyDroppedPaths([]string{mdPath, txtPath, dir, missing, ""})
	if len(got) != 3 {
		t.Fatalf("classifyDroppedPaths() returned %d items, want 3: %+v", len(got), got)
	}
	if got[0].Path != mdPath || got[0].IsDir || !got[0].IsEditable {
		t.Errorf("markdown item = %+v, want file with isEditable:true", got[0])
	}
	if got[1].Path != txtPath || got[1].IsDir || !got[1].IsEditable {
		t.Errorf("text item = %+v, want file with isEditable:true", got[1])
	}
	if got[2].Path != dir || !got[2].IsDir || got[2].IsEditable {
		t.Errorf("directory item = %+v, want directory with isDir:true", got[2])
	}
}

func TestClassifyDroppedPathsBinding(t *testing.T) {
	dir := t.TempDir()
	mdPath := filepath.Join(dir, "binding.md")
	writeTestFile(t, mdPath, "# Title\n")

	got := NewApp().ClassifyDroppedPaths([]string{mdPath})
	if len(got) != 1 {
		t.Fatalf("ClassifyDroppedPaths() returned %d items, want 1", len(got))
	}
	if got[0].Path != mdPath || got[0].IsDir || !got[0].IsEditable {
		t.Errorf("binding item = %+v, want editable file", got[0])
	}
}

func TestOpenExternalRejectsUnsupportedSchemes(t *testing.T) {
	app := NewApp()
	for _, url := range []string{
		"",
		"javascript:alert(1)",
		"file:///C:/secret.md",
		"data:text/html,<script>alert(1)</script>",
	} {
		if err := app.OpenExternal(url); err == nil {
			t.Errorf("OpenExternal(%q) expected error", url)
		}
	}
}

func TestCloseDialogLabels(t *testing.T) {
	zh := closeDialogLabelsForLanguage("zh")
	if zh.Title == "" || zh.Message == "" || zh.Confirm != "是" || zh.Cancel != "否" {
		t.Errorf("Chinese labels = %+v, want complete text with 是/否", zh)
	}
	en := closeDialogLabelsForLanguage("en")
	if en.Title == "" || en.Message == "" || en.Confirm != "Yes" || en.Cancel != "No" {
		t.Errorf("English labels = %+v, want complete text with Yes/No", en)
	}
	if got := closeDialogLabelsForLanguage("system"); got != zh {
		t.Errorf("system labels = %+v, want Chinese fallback %+v", got, zh)
	}
}

func TestCloseConfirmed(t *testing.T) {
	en := closeDialogLabelsForLanguage("en")
	for _, result := range []string{"Yes", "yes", " YES "} {
		if !closeConfirmed(result, en) {
			t.Errorf("closeConfirmed(%q) = false, want true", result)
		}
	}
	for _, result := range []string{"No", "no", "", "Error"} {
		if closeConfirmed(result, en) {
			t.Errorf("closeConfirmed(%q) = true, want false", result)
		}
	}

	zh := closeDialogLabelsForLanguage("zh")
	if !closeConfirmed("是", zh) || !closeConfirmed("Yes", zh) {
		t.Error("Chinese dialog should accept both 是 and Windows Yes")
	}
	if closeConfirmed("否", zh) || closeConfirmed("No", zh) {
		t.Error("Chinese dialog should reject both 否 and Windows No")
	}
}

func TestUILanguageFromSettings(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want string
	}{
		{name: "empty", raw: "", want: "zh"},
		{name: "invalid", raw: "{", want: "zh"},
		{name: "default", raw: `{"appearance":{}}`, want: "zh"},
		{name: "system", raw: `{"appearance":{"language":"system"}}`, want: "system"},
		{name: "english", raw: `{"appearance":{"language":"en"}}`, want: "en"},
		{name: "legacy double encoded", raw: `"{\"appearance\":{\"language\":\"en\"}}"`, want: "en"},
	}
	for _, tc := range cases {
		if got := uiLanguageFromSettings([]byte(tc.raw)); got != tc.want {
			t.Errorf("uiLanguageFromSettings(%s) = %q, want %q", tc.name, got, tc.want)
		}
	}
}

func TestCurrentUILanguageReadsSavedSettings(t *testing.T) {
	original := systemLanguage
	t.Cleanup(func() { systemLanguage = original })
	systemLanguage = func() string { return "zh-CN" }

	configDir := t.TempDir()
	if runtime.GOOS == "windows" {
		t.Setenv("APPDATA", configDir)
	} else {
		t.Setenv("XDG_CONFIG_HOME", configDir)
	}

	app := NewApp()
	if got := currentUILanguage(); got != "zh" {
		t.Fatalf("currentUILanguage() before save = %q, want zh", got)
	}
	if err := app.SaveSettings(json.RawMessage(`{"appearance":{"language":"en"}}`)); err != nil {
		t.Fatalf("SaveSettings() error = %v", err)
	}
	if got := currentUILanguage(); got != "en" {
		t.Errorf("currentUILanguage() after save = %q, want en", got)
	}
}

func TestCurrentUILanguageFollowsSystemLocale(t *testing.T) {
	original := systemLanguage
	t.Cleanup(func() { systemLanguage = original })

	configDir := t.TempDir()
	if runtime.GOOS == "windows" {
		t.Setenv("APPDATA", configDir)
	} else {
		t.Setenv("XDG_CONFIG_HOME", configDir)
	}
	app := NewApp()
	if err := app.SaveSettings(json.RawMessage(`{"appearance":{"language":"system"}}`)); err != nil {
		t.Fatalf("SaveSettings() error = %v", err)
	}

	systemLanguage = func() string { return "en-US" }
	if got := currentUILanguage(); got != "en" {
		t.Errorf("English system language = %q, want en", got)
	}
	systemLanguage = func() string { return "zh-CN" }
	if got := currentUILanguage(); got != "zh" {
		t.Errorf("Chinese system language = %q, want zh", got)
	}
}

func TestOpenDialogTitlesFollowLanguage(t *testing.T) {
	originalFile := openFileDialog
	originalDirectory := openDirectoryDialog
	t.Cleanup(func() {
		openFileDialog = originalFile
		openDirectoryDialog = originalDirectory
	})

	configDir := t.TempDir()
	if runtime.GOOS == "windows" {
		t.Setenv("APPDATA", configDir)
	} else {
		t.Setenv("XDG_CONFIG_HOME", configDir)
	}
	var fileTitle, directoryTitle string
	openFileDialog = func(_ context.Context, options wailsruntime.OpenDialogOptions) (string, error) {
		fileTitle = options.Title
		return "", nil
	}
	openDirectoryDialog = func(_ context.Context, options wailsruntime.OpenDialogOptions) (string, error) {
		directoryTitle = options.Title
		return "", nil
	}

	app := NewApp()
	for _, tc := range []struct {
		language    string
		fileTitle   string
		folderTitle string
	}{
		{language: "en", fileTitle: "Open file", folderTitle: "Select folder"},
		{language: "zh", fileTitle: "打开文件", folderTitle: "选择文件夹"},
	} {
		if err := app.SaveSettings(json.RawMessage(`{"appearance":{"language":"` + tc.language + `"}}`)); err != nil {
			t.Fatalf("SaveSettings() error = %v", err)
		}
		if _, err := app.OpenFileDialog(); err != nil {
			t.Fatalf("OpenFileDialog() error = %v", err)
		}
		if _, err := app.OpenDirectoryDialog(); err != nil {
			t.Fatalf("OpenDirectoryDialog() error = %v", err)
		}
		if fileTitle != tc.fileTitle || directoryTitle != tc.folderTitle {
			t.Errorf("titles for %q = %q / %q, want %q / %q", tc.language, fileTitle, directoryTitle, tc.fileTitle, tc.folderTitle)
		}
	}
}

func TestExtractEditableArgsFiltersFlags(t *testing.T) {
	paths := extractOpenableArgs([]string{"--flag", "notes.txt", "readme.md", "notes.MARKDOWN"})
	if len(paths) != 3 {
		t.Fatalf("expected 3 editable paths, got %d: %v", len(paths), paths)
	}
	for i, want := range []string{"notes.txt", "readme.md", "notes.MARKDOWN"} {
		if !filepath.IsAbs(paths[i]) || filepath.Base(paths[i]) != want {
			t.Errorf("path %d = %q, want absolute path ending in %q", i, paths[i], want)
		}
	}
}

func TestGetPendingOpenPathsDrainsQueue(t *testing.T) {
	app := NewApp()
	app.queueOpenPaths([]string{"first.md", "notes.txt"})

	first := app.GetPendingOpenPaths()
	if len(first) != 2 || filepath.Base(first[0]) != "first.md" || filepath.Base(first[1]) != "notes.txt" {
		t.Fatalf("unexpected pending paths: %v", first)
	}
	if second := app.GetPendingOpenPaths(); len(second) != 0 {
		t.Fatalf("expected empty queue after drain, got %v", second)
	}
}

func TestUnsavedExitState(t *testing.T) {
	app := NewApp()
	app.SetUnsavedCount(2)
	app.mu.Lock()
	prompting := app.quitPrompting
	count := app.unsavedCount
	app.mu.Unlock()
	if count != 2 || prompting {
		t.Fatalf("unsaved state = count %d, prompting %v, want 2/false", count, prompting)
	}

	app.mu.Lock()
	app.quitPrompting = true
	app.mu.Unlock()
	app.CancelQuit()
	app.mu.Lock()
	prompting = app.quitPrompting
	app.mu.Unlock()
	if prompting {
		t.Fatal("CancelQuit() did not clear the pending prompt")
	}

	app.SetUnsavedCount(-1)
	app.mu.Lock()
	count = app.unsavedCount
	app.mu.Unlock()
	if count != 0 {
		t.Fatalf("SetUnsavedCount(-1) = %d, want 0", count)
	}
}

func TestBeforeCloseVetoesOnceAndNeverTrapsWithoutContext(t *testing.T) {
	app := NewApp()
	ctx := context.Background()

	// No runtime context means the renderer cannot be asked: allow the close
	// instead of trapping the user in the app.
	if app.beforeClose(ctx) {
		t.Fatal("beforeClose() should allow exit when the renderer is unreachable")
	}

	app.mu.Lock()
	app.quitPrompting = true
	app.mu.Unlock()
	if !app.beforeClose(ctx) {
		t.Fatal("beforeClose() should veto while a prompt is already open")
	}

	app.CancelQuit()
	app.mu.Lock()
	app.quitApproved = true
	app.mu.Unlock()
	if app.beforeClose(ctx) {
		t.Fatal("beforeClose() should allow exit after approval")
	}
}

func TestNormalizeChoiceButtons(t *testing.T) {
	buttons, defaultButton, err := normalizeChoiceButtons(
		[]string{" Overwrite ", "Reload", "Cancel"},
		"Unknown",
	)
	if err != nil {
		t.Fatalf("normalizeChoiceButtons() error = %v", err)
	}
	if len(buttons) != 3 || buttons[0] != "Overwrite" || buttons[2] != "Cancel" {
		t.Fatalf("normalized buttons = %q, want trimmed labels", buttons)
	}
	if defaultButton != "Cancel" {
		t.Fatalf("defaultButton = %q, want last button Cancel", defaultButton)
	}

	buttons, defaultButton, err = normalizeChoiceButtons([]string{"Save", "Discard", "Cancel"}, "Discard")
	if err != nil || defaultButton != "Discard" {
		t.Fatalf("valid default = %q, err = %v, want Discard", defaultButton, err)
	}

	for _, invalid := range [][]string{nil, {"Only"}, {"A", ""}, {"A", "A"}} {
		if _, _, err := normalizeChoiceButtons(invalid, ""); err == nil {
			t.Errorf("normalizeChoiceButtons(%q) expected an error", invalid)
		}
	}
}

func TestMapMessageDialogResult(t *testing.T) {
	buttons := []string{"Save", "Discard", "Cancel"}
	cases := map[string]string{
		"Yes":     "Save",
		"No":      "Discard",
		"Cancel":  "Cancel",
		"Discard": "Discard",
		"other":   "",
	}
	for result, want := range cases {
		if got := mapMessageDialogResult(result, buttons); got != want {
			t.Errorf("mapMessageDialogResult(%q) = %q, want %q", result, got, want)
		}
	}
}

func TestConfirmChoiceDelegatesToNativeDialog(t *testing.T) {
	original := choiceDialog
	t.Cleanup(func() { choiceDialog = original })

	var gotButtons []string
	var gotDefault string
	choiceDialog = func(_ context.Context, title, message string, buttons []string, defaultButton string) (string, error) {
		if title != "Title" || message != "Message" {
			t.Errorf("dialog text = %q / %q", title, message)
		}
		gotButtons = append([]string(nil), buttons...)
		gotDefault = defaultButton
		return "Discard", nil
	}

	app := NewApp()
	app.ctx = context.Background()
	got, err := app.ConfirmChoice("Title", "Message", []string{" Save ", "Discard", "Cancel"}, "Cancel")
	if err != nil {
		t.Fatalf("ConfirmChoice() error = %v", err)
	}
	if got != "Discard" {
		t.Errorf("ConfirmChoice() = %q, want Discard", got)
	}
	if strings.Join(gotButtons, ",") != "Save,Discard,Cancel" || gotDefault != "Cancel" {
		t.Errorf("dialog buttons = %q, default = %q", gotButtons, gotDefault)
	}
}

func TestRevealInFileManager(t *testing.T) {
	original := revealInFileManager
	t.Cleanup(func() { revealInFileManager = original })

	var got string
	revealInFileManager = func(path string) error {
		got = path
		return nil
	}

	app := NewApp()
	if err := app.RevealInFileManager("/notes/doc.md"); err != nil {
		t.Fatalf("RevealInFileManager() error = %v", err)
	}
	if got != "/notes/doc.md" {
		t.Errorf("revealed path = %q, want /notes/doc.md", got)
	}
	if err := app.RevealInFileManager("   "); err == nil {
		t.Error("RevealInFileManager(blank) expected error")
	}
}
