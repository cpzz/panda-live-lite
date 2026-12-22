package backend

import (
	"bytes"
	"compress/zlib"
	"context"
	"errors"
	"io"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"testing"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

func TestSaveExportFileDialog(t *testing.T) {
	original := saveFileDialog
	defer func() { saveFileDialog = original }()
	var got wailsruntime.SaveDialogOptions
	saveFileDialog = func(_ context.Context, options wailsruntime.SaveDialogOptions) (string, error) {
		got = options
		return filepath.Join(options.DefaultDirectory, options.DefaultFilename+".pdf"), nil
	}
	app := NewApp()
	path, err := app.SaveExportFileDialog("/docs", "report", "pdf", "PDF files")
	if err != nil {
		t.Fatal(err)
	}
	if path != filepath.Join("/docs", "report.pdf") {
		t.Fatalf("path = %q", path)
	}
	if got.DefaultFilename != "report" || got.DefaultDirectory != "/docs" {
		t.Fatalf("options = %+v", got)
	}
	if len(got.Filters) != 1 || got.Filters[0].Pattern != "*.pdf" {
		t.Fatalf("filters = %+v", got)
	}
	if _, err := app.SaveExportFileDialog("/docs", "report", "", ""); err == nil {
		t.Fatal("expected error for empty extension")
	}
}

func TestWriteExportFile(t *testing.T) {
	app := NewApp()
	target := filepath.Join(t.TempDir(), "exported.html")
	if err := app.WriteExportFile(target, "<h1>hello</h1>"); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "<h1>hello</h1>" {
		t.Fatalf("content = %q", data)
	}
	if err := app.WriteExportFile("", "hello"); err == nil {
		t.Fatal("expected error for empty path")
	}
}

func TestExportPdf(t *testing.T) {
	original := printPdfCDP
	defer func() { printPdfCDP = original }()
	var gotHTML string
	printPdfCDP = func(_ context.Context, html string) ([]byte, error) {
		gotHTML = html
		return []byte("%PDF-1.4\n"), nil
	}
	app := NewApp()
	target := filepath.Join(t.TempDir(), "out.pdf")
	if err := app.ExportPdf("<h1>hello</h1>", target, "[]"); err != nil {
		t.Fatal(err)
	}
	if gotHTML != "<h1>hello</h1>" {
		t.Fatalf("html = %q", gotHTML)
	}
	data, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "%PDF-1.4\n" {
		t.Fatalf("pdf = %q", data)
	}
	if err := app.ExportPdf("<h1>hello</h1>", "", "[]"); err == nil {
		t.Fatal("expected error for empty path")
	}
	if err := app.ExportPdf("<h1>hello</h1>", filepath.Join(t.TempDir(), "out.txt"), "[]"); err == nil {
		t.Fatal("expected error for non-PDF path")
	}
}

func TestExportPdfCDPFailure(t *testing.T) {
	original := printPdfCDP
	defer func() { printPdfCDP = original }()
	printPdfCDP = func(context.Context, string) ([]byte, error) {
		return nil, errors.New("edge cdp unavailable")
	}
	app := NewApp()
	if err := app.ExportPdf("<h1>hello</h1>", filepath.Join(t.TempDir(), "out.pdf"), "[]"); err == nil {
		t.Fatal("expected CDP error")
	} else if !strings.Contains(err.Error(), "edge cdp unavailable") {
		t.Fatalf("error = %v", err)
	}
}

func TestExportPdfMissingDirectory(t *testing.T) {
	original := printPdfCDP
	defer func() { printPdfCDP = original }()
	printPdfCDP = func(context.Context, string) ([]byte, error) {
		return []byte("%PDF-1.4\n"), nil
	}
	target := filepath.Join(t.TempDir(), "missing", "out.pdf")
	app := NewApp()
	err := app.ExportPdf("<h1>hello</h1>", target, "[]")
	if err == nil || !strings.Contains(err.Error(), "export directory is unavailable") {
		t.Fatalf("expected missing directory error, got %v", err)
	}
}

func TestFindEdgeExecutableOverride(t *testing.T) {
	dir := t.TempDir()
	stub := filepath.Join(dir, "msedge.exe")
	if err := os.WriteFile(stub, []byte("stub"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PANDA_EDGE_PATH", stub)
	path, err := findEdgeExecutable()
	if err != nil || path != stub {
		t.Fatalf("findEdgeExecutable() = %q, %v", path, err)
	}
}

func TestExportPdfCDPRealEdge(t *testing.T) {
	if _, err := findEdgeExecutable(); err != nil {
		t.Skip("Edge not available")
	}
	targets := []string{
		filepath.Join(t.TempDir(), "panda pdf 中文.pdf"),
	}
	if runtime.GOOS == "windows" {
		deep := filepath.Join(
			t.TempDir(),
			strings.Repeat("d", 100),
			strings.Repeat("e", 100),
			strings.Repeat("f", 80),
		)
		if err := os.MkdirAll(extendedWindowsPath(deep), 0o755); err != nil {
			t.Fatal(err)
		}
		longTarget := filepath.Join(deep, "out.pdf")
		if len(longTarget) <= 260 {
			t.Fatalf("expected long path, got %d chars", len(longTarget))
		}
		targets = append(targets, longTarget)
	}
	html := `<!doctype html><meta charset="utf-8"><nav class="export-toc">` +
		`<a href="#panda-toc-0">第一章</a></nav>` +
		`<h1><span id="panda-toc-0"></span>第一章</h1><p>正文</p>`
	bookmarks := `[{"id":"panda-toc-0","title":"第一章","level":1}]`
	app := NewApp()
	for _, target := range targets {
		if err := app.ExportPdf(html, target, bookmarks); err != nil {
			t.Fatalf("ExportPdf(%q): %v", target, err)
		}
		readPath := target
		if runtime.GOOS == "windows" && len(target) > 260 {
			readPath = extendedWindowsPath(target)
		}
		data, err := os.ReadFile(readPath)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.HasPrefix(data, []byte("%PDF-")) {
			t.Fatalf("invalid PDF header in %q", target)
		}
		if !bytes.Contains(data, []byte("/Type /Outlines")) {
			t.Fatalf("bookmarks were not attached in %q", target)
		}
	}
}

var pdfFillColorRe = regexp.MustCompile(`([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+rg\b`)

func pdfContainsFillColor(pdf []byte, wantR, wantG, wantB float64) bool {
	for {
		start := bytes.Index(pdf, []byte("stream"))
		if start < 0 {
			return false
		}
		start += len("stream")
		if start < len(pdf) && pdf[start] == '\r' {
			start++
		}
		if start < len(pdf) && pdf[start] == '\n' {
			start++
		}
		end := bytes.Index(pdf[start:], []byte("endstream"))
		if end < 0 {
			return false
		}
		zr, err := zlib.NewReader(bytes.NewReader(pdf[start : start+end]))
		if err == nil {
			decoded, readErr := io.ReadAll(zr)
			_ = zr.Close()
			if readErr == nil {
				for _, match := range pdfFillColorRe.FindAllStringSubmatch(string(decoded), -1) {
					r, err1 := strconv.ParseFloat(match[1], 64)
					g, err2 := strconv.ParseFloat(match[2], 64)
					b, err3 := strconv.ParseFloat(match[3], 64)
					if err1 == nil && err2 == nil && err3 == nil &&
						math.Abs(r-wantR) < 0.02 && math.Abs(g-wantG) < 0.02 && math.Abs(b-wantB) < 0.02 {
						return true
					}
				}
			}
		}
		pdf = pdf[start+end+len("endstream"):]
	}
}

func TestExportPdfPrintsBackgroundColors(t *testing.T) {
	if _, err := findEdgeExecutable(); err != nil {
		t.Skip("Edge not available")
	}
	html := `<!doctype html><meta charset="utf-8"><style>` +
		`.swatch { display: inline-block; width: 12px; height: 12px; background: #2da44e; }` +
		`</style><p><span class="swatch"></span>正常数据包</p>`
	data, err := printPdfWithEdgeCDP(context.Background(), html)
	if err != nil {
		t.Fatal(err)
	}
	if !pdfContainsFillColor(data, 0.1765, 0.6431, 0.3059) {
		t.Fatal("background swatch color was not printed into the PDF")
	}
}
