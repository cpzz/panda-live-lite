package backend

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSaveImageWritesToAssetsAndReturnsRelativePath(t *testing.T) {
	dir := t.TempDir()
	doc := filepath.Join(dir, "note.md")
	if err := os.WriteFile(doc, []byte("# note"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := &App{}
	data := base64.StdEncoding.EncodeToString([]byte("png-bytes"))
	result, err := app.SaveImage(doc, "image/png", data)
	if err != nil {
		t.Fatalf("SaveImage: %v", err)
	}
	if !strings.HasPrefix(result.Path, "assets/") || !strings.HasSuffix(result.Path, ".png") {
		t.Fatalf("unexpected relative path: %q", result.Path)
	}
	stored, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(result.Path)))
	if err != nil {
		t.Fatalf("read stored image: %v", err)
	}
	if string(stored) != "png-bytes" {
		t.Fatalf("stored bytes = %q", stored)
	}

	// Same bytes produce the same hash suffix, so a repeat write is idempotent in name.
	again, err := app.SaveImage(doc, "image/png", data)
	if err != nil {
		t.Fatalf("second SaveImage: %v", err)
	}
	if again.Path != result.Path {
		t.Fatalf("paths differ: %q vs %q", result.Path, again.Path)
	}
}

func TestSaveImageRejectsInvalidPayloads(t *testing.T) {
	dir := t.TempDir()
	doc := filepath.Join(dir, "note.md")
	app := &App{}

	cases := []struct {
		name string
		mime string
		data string
	}{
		{"unsupported mime", "image/svg+xml", base64.StdEncoding.EncodeToString([]byte("<svg/>"))},
		{"bad base64", "image/png", "not-base64!!"},
		{"empty data", "image/png", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := app.SaveImage(doc, tc.mime, tc.data); err == nil {
				t.Fatal("expected error")
			}
		})
	}
	if _, err := app.SaveImage("", "image/png", base64.StdEncoding.EncodeToString([]byte("x"))); err == nil {
		t.Fatal("expected error for empty document path")
	}
}

func TestReadBase64(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "pic.webp")
	if err := os.WriteFile(path, []byte("webp-bytes"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := &App{}
	result, err := app.ReadBase64(path)
	if err != nil {
		t.Fatalf("ReadBase64: %v", err)
	}
	if result.Mime != "image/webp" {
		t.Fatalf("mime = %q", result.Mime)
	}
	decoded, err := base64.StdEncoding.DecodeString(result.Data)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if string(decoded) != "webp-bytes" {
		t.Fatalf("data = %q", decoded)
	}

	pdfPath := filepath.Join(dir, "report.pdf")
	if err := os.WriteFile(pdfPath, []byte("%PDF-1.7"), 0o644); err != nil {
		t.Fatal(err)
	}
	pdfResult, err := app.ReadBase64(pdfPath)
	if err != nil {
		t.Fatalf("ReadBase64(pdf): %v", err)
	}
	if pdfResult.Mime != "application/pdf" {
		t.Fatalf("pdf mime = %q", pdfResult.Mime)
	}

	if _, err := app.ReadBase64(filepath.Join(dir, "note.txt")); err == nil {
		t.Fatal("expected error for unsupported file path")
	}
	if _, err := app.ReadBase64(""); err == nil {
		t.Fatal("expected error for empty path")
	}
}
