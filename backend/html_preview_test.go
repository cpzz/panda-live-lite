package backend

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestIsOpenablePathCoversImagesButNotSvgAsBitmap(t *testing.T) {
	for _, name := range []string{"page.html", "page.htm", "page.xhtml", "main.ts", "photo.PNG", "icon.ICO"} {
		if !isOpenablePath(name) {
			t.Errorf("isOpenablePath(%q) = false, want true", name)
		}
	}
	for _, name := range []string{"payload.exe", "report.pdf"} {
		if isOpenablePath(name) {
			t.Errorf("isOpenablePath(%q) = true, want false", name)
		}
	}
	if !isImagePath("diagram.svg") {
		t.Error("SVG must remain readable as an inline image")
	}
	if isBitmapPath("diagram.svg") {
		t.Error("SVG must not be treated as a binary image document")
	}
	if !isBitmapPath("photo.webp") {
		t.Error("WebP must be a binary image document")
	}
}

func TestIsHtmlPath(t *testing.T) {
	for _, name := range []string{"page.html", "page.HTM", "page.xhtml"} {
		if !isHtmlPath(name) {
			t.Errorf("isHtmlPath(%q) = false, want true", name)
		}
	}
	for _, name := range []string{"page.md", "photo.png", "no-extension"} {
		if isHtmlPath(name) {
			t.Errorf("isHtmlPath(%q) = true, want false", name)
		}
	}
}

func TestBuildHtmlPreviewDocInjectsBeforeBodyEnd(t *testing.T) {
	html := buildHtmlPreviewDoc("<html><body><p>hi</p></body></html>")
	scriptAt := strings.Index(html, "<script>")
	bodyAt := strings.Index(html, "</body>")
	if scriptAt < 0 || bodyAt < 0 || scriptAt > bodyAt {
		t.Fatalf("script not injected before </body>: %q", html)
	}
	if !strings.Contains(html, "fit-width-request") {
		t.Error("injected script missing fit-width protocol")
	}
	if !strings.Contains(html, "theme") || !strings.Contains(html, "data-theme") {
		t.Error("injected script missing theme bridge")
	}
}

func TestBuildXhtmlPreviewDocWrapsScriptInCData(t *testing.T) {
	html := buildXhtmlPreviewDoc("<html><body><p>hi</p></body></html>")
	if !strings.Contains(html, "//<![CDATA[") || !strings.Contains(html, "//]]>") {
		t.Error("XHTML script missing CDATA wrapper")
	}
}

func TestHtmlPreviewSessionServesEntryAndLocalAsset(t *testing.T) {
	dir := t.TempDir()
	entry := filepath.Join(dir, "index.html")
	if err := os.WriteFile(entry, []byte("<html><body><link rel=stylesheet href=style.css></body></html>"), 0o600); err != nil {
		t.Fatalf("write entry: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "style.css"), []byte("body{color:red}"), 0o600); err != nil {
		t.Fatalf("write asset: %v", err)
	}

	app := NewApp()
	result, err := app.OpenHtmlPreview(entry, "<html><body><p>edited</p></body></html>")
	if err != nil {
		t.Fatalf("OpenHtmlPreview() error = %v", err)
	}
	defer app.CloseHtmlPreview(result.ID)

	response, err := http.Get(result.URL)
	if err != nil {
		t.Fatalf("GET entry: %v", err)
	}
	body, _ := io.ReadAll(response.Body)
	_ = response.Body.Close()
	if !strings.Contains(string(body), "edited") || strings.Contains(string(body), "hi</p>") {
		t.Errorf("entry did not serve in-memory content: %q", body)
	}
	if !strings.Contains(string(body), "<script>") {
		t.Error("entry missing injected zoom bridge")
	}

	assetURL := strings.TrimSuffix(result.URL, "index.html") + "style.css"
	asset, err := http.Get(assetURL)
	if err != nil {
		t.Fatalf("GET asset: %v", err)
	}
	css, _ := io.ReadAll(asset.Body)
	_ = asset.Body.Close()
	if string(css) != "body{color:red}" {
		t.Errorf("asset body = %q", css)
	}

	if err := app.UpdateHtmlPreview(result.ID, "<p>updated</p>"); err != nil {
		t.Fatalf("UpdateHtmlPreview() error = %v", err)
	}
	response, err = http.Get(result.URL)
	if err != nil {
		t.Fatalf("GET updated entry: %v", err)
	}
	body, _ = io.ReadAll(response.Body)
	_ = response.Body.Close()
	if !strings.Contains(string(body), "updated") {
		t.Errorf("updated content not served: %q", body)
	}
}

func TestHtmlPreviewRejectsNonHtmlFiles(t *testing.T) {
	if _, err := NewApp().OpenHtmlPreview("notes.md", "# title"); err == nil {
		t.Error("OpenHtmlPreview expected error for non-HTML path")
	}
}
