package backend

import (
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// imageExtMIME maps allowed image extensions to their data-URL MIME type.
// SVG is included so markdown images can embed local diagram exports.
var imageExtMIME = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".gif":  "image/gif",
	".webp": "image/webp",
	".bmp":  "image/bmp",
	".ico":  "image/x-icon",
	".svg":  "image/svg+xml",
}

// bitmapExtMIME lists binary image formats that are opened as image documents.
// SVG is intentionally excluded: it stays an editable text document with its
// own standalone preview pipeline.
var bitmapExtMIME = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".gif":  "image/gif",
	".webp": "image/webp",
	".bmp":  "image/bmp",
	".ico":  "image/x-icon",
}

// pdfExtMIME lists binary PDF documents opened as read-only previews.
var pdfExtMIME = map[string]string{
	".pdf": "application/pdf",
}

// ImageFile carries an image payload for inline display in the renderer.
type ImageFile struct {
	Mime string `json:"mime"`
	Data string `json:"data"`
}

// isImagePath reports whether the path has an allowed image extension.
func isImagePath(path string) bool {
	_, ok := imageExtMIME[strings.ToLower(filepath.Ext(path))]
	return ok
}

// isBitmapPath reports whether the path is a binary image opened as a document.
func isBitmapPath(path string) bool {
	_, ok := bitmapExtMIME[strings.ToLower(filepath.Ext(path))]
	return ok
}

// isPdfPath reports whether the path is a binary PDF document.
func isPdfPath(path string) bool {
	_, ok := pdfExtMIME[strings.ToLower(filepath.Ext(path))]
	return ok
}

// isOpenablePath reports whether a path can be opened as a document: an
// editable text file (including names without a known extension), a bitmap,
// or a PDF preview.
func isOpenablePath(path string) bool {
	return isEditableTextPath(path) || isBitmapPath(path) || isPdfPath(path)
}

// ReadImageFile reads an image as base64 for inline <img src="data:..."> use.
// Only known image extensions are accepted; no other file type can be read
// through this channel. The caller resolves relative paths against the markdown
// document directory and rejects path traversal before reaching here.
func (a *App) ReadImageFile(path string) (ImageFile, error) {
	if path == "" {
		return ImageFile{}, errors.New("empty image path")
	}
	ext := strings.ToLower(filepath.Ext(path))
	mimeType, ok := imageExtMIME[ext]
	if !ok {
		return ImageFile{}, errors.New("unsupported image type")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ImageFile{}, err
	}
	// MIME comes from the declared extension, never content sniffing, so an
	// arbitrary file cannot be served as an active document type.
	return ImageFile{
		Mime: mimeType,
		Data: base64.StdEncoding.EncodeToString(data),
	}, nil
}
