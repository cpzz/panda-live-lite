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

func TestReadMarkdownDocumentRejectsUnsupportedFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "payload.exe")
	writeTestFile(t, path, "MZ")

	if _, err := NewApp().ReadMarkdownDocument(path); err == nil {
		t.Fatal("ReadMarkdownDocument() expected error for unsupported file")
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

func TestWriteMarkdownDocumentRejectsUnsupportedFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "payload.exe")
	writeTestFile(t, path, "MZ")

	if _, err := NewApp().WriteMarkdownDocument(path, "edit\n", "", ""); err == nil {
		t.Fatal("WriteMarkdownDocument() expected error for unsupported file")
	}
	data, _ := os.ReadFile(path)
	if string(data) != "MZ" {
		t.Errorf("file = %q, want it untouched", string(data))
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
