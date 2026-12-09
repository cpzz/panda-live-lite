package backend

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReadImageFileAcceptsImageTypes(t *testing.T) {
	dir := t.TempDir()
	cases := []struct {
		name string
		mime string
	}{
		{"pic.png", "image/png"},
		{"photo.JPG", "image/jpeg"},
		{"anim.gif", "image/gif"},
		{"vector.svg", "image/svg+xml"},
		{"pic.webp", "image/webp"},
		{"pic.bmp", "image/bmp"},
		{"favicon.ico", "image/x-icon"},
	}
	for _, tc := range cases {
		path := filepath.Join(dir, tc.name)
		writeTestFile(t, path, "binary-placeholder")
		got, err := NewApp().ReadImageFile(path)
		if err != nil {
			t.Errorf("ReadImageFile(%q) error = %v", tc.name, err)
			continue
		}
		if got.Mime != tc.mime {
			t.Errorf("ReadImageFile(%q).Mime = %q, want %q", tc.name, got.Mime, tc.mime)
		}
		decoded, err := base64.StdEncoding.DecodeString(got.Data)
		if err != nil {
			t.Errorf("ReadImageFile(%q) data is not base64: %v", tc.name, err)
			continue
		}
		if string(decoded) != "binary-placeholder" {
			t.Errorf("ReadImageFile(%q) decoded = %q", tc.name, decoded)
		}
	}
}

func TestReadImageFileRejectsNonImages(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"secret.txt", "notes.md", "payload.html", "noext"} {
		path := filepath.Join(dir, name)
		writeTestFile(t, path, "content")
		if _, err := NewApp().ReadImageFile(path); err == nil {
			t.Errorf("ReadImageFile(%q) expected error for non-image file", name)
		}
	}
}

func TestReadImageFileMissingFile(t *testing.T) {
	if _, err := NewApp().ReadImageFile(filepath.Join(t.TempDir(), "missing.png")); err == nil {
		t.Error("ReadImageFile expected error for a missing file")
	}
}

func TestStatFileAcceptsImages(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "image.png")
	content := []byte("image-bytes")
	if err := os.WriteFile(path, content, 0o600); err != nil {
		t.Fatalf("write image: %v", err)
	}
	stat, err := NewApp().StatFile(path)
	if err != nil {
		t.Fatalf("StatFile(image) error = %v", err)
	}
	if stat.Size != int64(len(content)) {
		t.Errorf("StatFile(image).Size = %d, want %d", stat.Size, len(content))
	}
}

func TestStatFileRejectsUnsupportedFiles(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "payload.exe")
	writeTestFile(t, path, "MZ")
	if _, err := NewApp().StatFile(path); err == nil {
		t.Error("StatFile expected error for unsupported file type")
	} else if !strings.Contains(err.Error(), "supported text and image") {
		t.Errorf("StatFile error = %q, want supported-text-and-image message", err.Error())
	}
}
