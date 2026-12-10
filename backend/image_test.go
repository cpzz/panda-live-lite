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

func TestStatFileRejectsDirectory(t *testing.T) {
	if _, err := NewApp().StatFile(t.TempDir()); err == nil {
		t.Error("StatFile expected an error for a directory")
	} else if !strings.Contains(err.Error(), "directory has no file metadata") {
		t.Errorf("StatFile error = %q, want directory message", err.Error())
	}
}

func TestStatFileAcceptsPlainTextName(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "notes")
	writeTestFile(t, path, "plain text")
	stat, err := NewApp().StatFile(path)
	if err != nil {
		t.Fatalf("StatFile() error = %v", err)
	}
	if stat.Size != int64(len("plain text")) {
		t.Errorf("StatFile().Size = %d, want %d", stat.Size, len("plain text"))
	}
}
