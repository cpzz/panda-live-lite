package backend

import (
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// saveImageMimeExt lists image MIME types accepted for on-disk storage.
// SVG is excluded so an executable script cannot be written into a document
// directory through paste or drop.
var saveImageMimeExt = map[string]string{
	"image/png":  "png",
	"image/jpeg": "jpg",
	"image/gif":  "gif",
	"image/webp": "webp",
	"image/bmp":  "bmp",
}

const maxSaveImageBytes = 20 * 1024 * 1024

// SaveImageResult carries the document-relative path of a stored image.
type SaveImageResult struct {
	Path string `json:"path"`
}

// ReadBase64 reads a supported image or PDF as base64 plus its
// extension-derived MIME type. It is used by the WYSIWYG image node to inline
// relative-path images and by standalone PDF previews to load document bytes.
func (a *App) ReadBase64(path string) (ImageFile, error) {
	if path == "" {
		return ImageFile{}, errors.New("empty path")
	}
	ext := strings.ToLower(filepath.Ext(path))
	mimeType, ok := imageExtMIME[ext]
	if !ok {
		mimeType, ok = pdfExtMIME[ext]
	}
	if !ok {
		return ImageFile{}, fmt.Errorf("unsupported file type: %s", ext)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ImageFile{}, err
	}
	return ImageFile{
		Mime: mimeType,
		Data: base64.StdEncoding.EncodeToString(data),
	}, nil
}

// SaveImage writes a pasted or dropped image into the document's assets/
// directory and returns a POSIX-style path relative to the document. The
// caller supplies base64-encoded data so the binding stays a plain string.
func (a *App) SaveImage(documentPath, mime, base64Data string) (SaveImageResult, error) {
	if documentPath == "" {
		return SaveImageResult{}, errors.New("empty document path")
	}
	ext, ok := saveImageMimeExt[strings.ToLower(mime)]
	if !ok {
		return SaveImageResult{}, fmt.Errorf("unsupported image type: %s", mime)
	}
	bytes, err := base64.StdEncoding.DecodeString(base64Data)
	if err != nil {
		return SaveImageResult{}, errors.New("invalid base64 image data")
	}
	if len(bytes) == 0 {
		return SaveImageResult{}, errors.New("empty image data")
	}
	if len(bytes) > maxSaveImageBytes {
		return SaveImageResult{}, fmt.Errorf("image exceeds %d bytes", maxSaveImageBytes)
	}

	documentDir := filepath.Dir(absPath(documentPath))
	assetsDir := filepath.Join(documentDir, "assets")
	if err := os.MkdirAll(assetsDir, 0o755); err != nil {
		return SaveImageResult{}, err
	}

	hash := sha256.Sum256(bytes)
	name := fmt.Sprintf("%s-%x.%s", time.Now().Format("20060102-150405"), hash[:4], ext)
	if err := os.WriteFile(filepath.Join(assetsDir, name), bytes, 0o644); err != nil {
		return SaveImageResult{}, err
	}
	return SaveImageResult{Path: "assets/" + name}, nil
}

// absPath resolves a document path to absolute, tolerating already-absolute
// paths on both Windows and POSIX.
func absPath(path string) string {
	if filepath.IsAbs(path) {
		return path
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return path
	}
	return absolute
}
