package backend

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReadMarkdownDocumentNormalizesLineEndings(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	writeTestFile(t, path, "# Title\r\n\r\nBody\r\n")

	doc, err := NewApp().ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if doc.Content != "# Title\n\nBody\n" {
		t.Errorf("Content = %q, want LF-normalized text", doc.Content)
	}
	if doc.Eol != "crlf" {
		t.Errorf("Eol = %q, want crlf", doc.Eol)
	}
	if doc.ReadOnly {
		t.Error("ReadOnly = true, want false for UTF-8")
	}
	if doc.Encoding != "utf-8" {
		t.Errorf("Encoding = %q, want utf-8", doc.Encoding)
	}
}

func TestReadMarkdownDocumentReportsBom(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	if err := os.WriteFile(path, append([]byte{0xef, 0xbb, 0xbf}, []byte("# Title\n")...), 0o644); err != nil {
		t.Fatalf("write test file: %v", err)
	}

	doc, err := NewApp().ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if !doc.Bom {
		t.Error("Bom = false, want true")
	}
	if doc.Content != "# Title\n" {
		t.Errorf("Content = %q, want text without the BOM", doc.Content)
	}
}

func TestReadMarkdownDocumentMarksUnsupportedEncodingReadOnly(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	// UTF-16LE BOM followed by "# " in UTF-16LE.
	data := []byte{0xff, 0xfe, '#', 0x00, ' ', 0x00}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatalf("write test file: %v", err)
	}

	doc, err := NewApp().ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if !doc.ReadOnly {
		t.Error("ReadOnly = false, want true for UTF-16")
	}
	if doc.Content != "# " {
		t.Errorf("Content = %q, want %q", doc.Content, "# ")
	}
}

func TestReadMarkdownDocumentRejectsBitmapFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "photo.png")
	writeTestFile(t, path, "not text")

	if _, err := NewApp().ReadMarkdownDocument(path); err == nil {
		t.Fatal("ReadMarkdownDocument() expected error for a bitmap file")
	}
}

func TestReadMarkdownDocumentAcceptsPlainTextNames(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"notes", "notes.custom", ".gitignore"} {
		path := filepath.Join(dir, name)
		writeTestFile(t, path, "plain text\n")
		doc, err := NewApp().ReadMarkdownDocument(path)
		if err != nil {
			t.Fatalf("ReadMarkdownDocument(%q) error = %v", name, err)
		}
		if doc.Content != "plain text\n" {
			t.Errorf("ReadMarkdownDocument(%q) content = %q", name, doc.Content)
		}
	}
}

func TestReadMarkdownDocumentAcceptsShikiLanguage(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "main.ts")
	writeTestFile(t, path, "const value: number = 1;\n")

	doc, err := NewApp().ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if doc.Content != "const value: number = 1;\n" {
		t.Errorf("content = %q, want TypeScript source", doc.Content)
	}
}

func TestWriteMarkdownDocumentPreservesDetectedLineEndings(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	writeTestFile(t, path, "# Title\r\n\r\nBody\r\n")

	app := NewApp()
	doc, err := app.ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if _, err := app.WriteMarkdownDocument(path, "# Title\n\nBody edited\n", doc.Hash, ""); err != nil {
		t.Fatalf("WriteMarkdownDocument() error = %v", err)
	}

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	if string(data) != "# Title\r\n\r\nBody edited\r\n" {
		t.Errorf("file = %q, want CRLF preserved", string(data))
	}
}

func TestWriteMarkdownDocumentPreservesBom(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	if err := os.WriteFile(path, append([]byte{0xef, 0xbb, 0xbf}, []byte("# Title\n")...), 0o644); err != nil {
		t.Fatalf("write test file: %v", err)
	}

	app := NewApp()
	doc, err := app.ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	result, err := app.WriteMarkdownDocument(path, "# Edited\n", doc.Hash, "")
	if err != nil {
		t.Fatalf("WriteMarkdownDocument() error = %v", err)
	}

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	if string(data) != "\ufeff# Edited\n" {
		t.Errorf("file = %q, want BOM preserved", string(data))
	}
	if result.Hash != sha256Hex(data) {
		t.Errorf("Hash = %q, want hash of the written bytes", result.Hash)
	}
}

func TestWriteMarkdownDocumentHonoursExplicitEol(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	writeTestFile(t, path, "# Title\n")

	app := NewApp()
	doc, err := app.ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if _, err := app.WriteMarkdownDocument(path, "# Title\n\nBody\n", doc.Hash, "crlf"); err != nil {
		t.Fatalf("WriteMarkdownDocument() error = %v", err)
	}

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	if string(data) != "# Title\r\n\r\nBody\r\n" {
		t.Errorf("file = %q, want CRLF", string(data))
	}
}

func TestWriteMarkdownDocumentRefusesExternalModification(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	writeTestFile(t, path, "# Title\n")

	app := NewApp()
	doc, err := app.ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	writeTestFile(t, path, "# Changed by another editor\n")

	_, err = app.WriteMarkdownDocument(path, "# My edit\n", doc.Hash, "")
	if err == nil {
		t.Fatal("WriteMarkdownDocument() expected a conflict error")
	}
	if !strings.HasPrefix(err.Error(), errFileChanged) {
		t.Errorf("error = %q, want %q prefix", err.Error(), errFileChanged)
	}

	data, _ := os.ReadFile(path)
	if string(data) != "# Changed by another editor\n" {
		t.Errorf("file = %q, want the external change left untouched", string(data))
	}
}

func TestWriteMarkdownDocumentRefusesDeletedFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	writeTestFile(t, path, "# Title\n")

	app := NewApp()
	doc, err := app.ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatalf("remove test file: %v", err)
	}

	_, err = app.WriteMarkdownDocument(path, "# My edit\n", doc.Hash, "")
	if err == nil {
		t.Fatal("WriteMarkdownDocument() expected a conflict error for a deleted file")
	}
	if !strings.HasPrefix(err.Error(), errFileChanged) {
		t.Errorf("error = %q, want %q prefix", err.Error(), errFileChanged)
	}
}

func TestWriteMarkdownDocumentRefusesUnsupportedEncoding(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	data := []byte{0xff, 0xfe, '#', 0x00}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatalf("write test file: %v", err)
	}

	app := NewApp()
	doc, err := app.ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	_, err = app.WriteMarkdownDocument(path, "# My edit\n", doc.Hash, "")
	if err == nil {
		t.Fatal("WriteMarkdownDocument() expected an encoding error")
	}
	if !strings.HasPrefix(err.Error(), errEncodingUnsupported) {
		t.Errorf("error = %q, want %q prefix", err.Error(), errEncodingUnsupported)
	}
}

func TestWriteMarkdownDocumentRejectsBitmapFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "photo.png")
	writeTestFile(t, path, "not text")

	if _, err := NewApp().WriteMarkdownDocument(path, "edit\n", "", ""); err == nil {
		t.Fatal("WriteMarkdownDocument() expected error for a bitmap file")
	}
	data, _ := os.ReadFile(path)
	if string(data) != "not text" {
		t.Errorf("file = %q, want it untouched", string(data))
	}
}

func TestWriteMarkdownDocumentAcceptsPlainTextName(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "notes")
	writeTestFile(t, path, "plain text\n")

	doc, err := NewApp().ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if _, err := NewApp().WriteMarkdownDocument(path, "changed\n", doc.Hash, doc.Eol); err != nil {
		t.Fatalf("WriteMarkdownDocument() error = %v", err)
	}
	data, err := os.ReadFile(path)
	if err != nil || string(data) != "changed\n" {
		t.Errorf("file = %q, error = %v, want changed text", string(data), err)
	}
}

func TestWriteMarkdownDocumentLeavesNoTemporaryFiles(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "readme.md")
	writeTestFile(t, path, "# Title\n")

	app := NewApp()
	doc, err := app.ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if _, err := app.WriteMarkdownDocument(path, "# Edited\n", doc.Hash, ""); err != nil {
		t.Fatalf("WriteMarkdownDocument() error = %v", err)
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "readme.md" {
		names := make([]string, 0, len(entries))
		for _, entry := range entries {
			names = append(names, entry.Name())
		}
		t.Errorf("dir entries = %v, want only readme.md", names)
	}
}

func TestCreateDocumentWritesEmptyFileAndReportsState(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.md")

	result, err := NewApp().CreateDocument(path)
	if err != nil {
		t.Fatalf("CreateDocument() error = %v", err)
	}
	if result.Size != 0 {
		t.Errorf("Size = %d, want 0", result.Size)
	}
	if result.Hash != sha256Hex(nil) {
		t.Errorf("Hash = %s, want %s", result.Hash, sha256Hex(nil))
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read created file: %v", err)
	}
	if len(data) != 0 {
		t.Errorf("created file has %d bytes, want 0", len(data))
	}
	doc, err := NewApp().ReadMarkdownDocument(path)
	if err != nil {
		t.Fatalf("ReadMarkdownDocument() error = %v", err)
	}
	if doc.Hash != result.Hash || doc.Content != "" {
		t.Errorf("read back hash=%s content=%q, want %s and empty", doc.Hash, doc.Content, result.Hash)
	}
}

func TestCreateDocumentRefusesToOverwriteExistingFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "notes.md")
	writeTestFile(t, path, "# Keep me\n")

	if _, err := NewApp().CreateDocument(path); err == nil ||
		!strings.HasPrefix(err.Error(), errFileExists) {
		t.Fatalf("CreateDocument() error = %v, want %s prefix", err, errFileExists)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read preserved file: %v", err)
	}
	if string(data) != "# Keep me\n" {
		t.Errorf("existing file changed to %q", string(data))
	}
}

func TestCreateDocumentAcceptsPlainTextNames(t *testing.T) {
	for _, name := range []string{"notes", "notes.unknownext", ".gitignore"} {
		path := filepath.Join(t.TempDir(), name)
		if _, err := NewApp().CreateDocument(path); err != nil {
			t.Errorf("CreateDocument(%q) error = %v", name, err)
			continue
		}
		doc, err := NewApp().ReadMarkdownDocument(path)
		if err != nil {
			t.Errorf("ReadMarkdownDocument(%q) error = %v", name, err)
			continue
		}
		if doc.Content != "" || doc.Size != 0 {
			t.Errorf("created %q is not empty: content=%q size=%d", name, doc.Content, doc.Size)
		}
	}
}

func TestCreateDocumentRejectsBitmapFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "photo.png")
	if _, err := NewApp().CreateDocument(path); err == nil {
		t.Fatal("CreateDocument() should reject a bitmap path")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("bitmap file should not be created, stat error = %v", err)
	}
}
