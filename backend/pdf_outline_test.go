package backend

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

func buildStubPdf(t *testing.T) []byte {
	t.Helper()
	return buildStubPdfWithDests(t, []string{"panda-toc-0", "panda-toc-1"})
}

func buildStubPdfWithDests(t *testing.T, destNames []string) []byte {
	t.Helper()
	dests := make([]string, 0, len(destNames))
	for i, name := range destNames {
		dests = append(dests, fmt.Sprintf("/%s [4 0 R /XYZ 10 %d 0]", name, 700-i*50))
	}
	objects := []string{
		"<< /Type /Catalog /Pages 2 0 R /Dests 3 0 R >>",
		"<< /Type /Pages /Kids [4 0 R] /Count 1 >>",
		"<< " + strings.Join(dests, " ") + " >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>",
	}
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")
	offsets := make([]int, len(objects))
	for i, body := range objects {
		offsets[i] = buf.Len()
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", i+1, body)
	}
	xrefStart := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n0000000000 65535 f \n", len(objects)+1)
	for _, offset := range offsets {
		fmt.Fprintf(&buf, "%010d 00000 n \n", offset)
	}
	fmt.Fprintf(&buf, "trailer\n<</Size %d /Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n", len(objects)+1, xrefStart)
	return buf.Bytes()
}

func TestAttachPdfBookmarks(t *testing.T) {
	path := filepath.Join(t.TempDir(), "outlined.pdf")
	original := buildStubPdf(t)
	if err := os.WriteFile(path, original, 0o644); err != nil {
		t.Fatal(err)
	}
	bookmarks := []ExportBookmark{
		{ID: "panda-toc-0", Title: "第一章 Title", Level: 1},
		{ID: "panda-toc-1", Title: "小节", Level: 2},
		{ID: "missing", Title: "Ignored", Level: 1},
	}
	payload, err := json.Marshal(bookmarks)
	if err != nil {
		t.Fatal(err)
	}
	app := NewApp()
	if err := app.attachBookmarks(path, string(payload)); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	result := string(data)
	if !strings.Contains(result, "/Type /Outlines") || !strings.Contains(result, "/PageMode /UseOutlines") {
		t.Fatal("outlines dictionary or page mode missing")
	}
	if !strings.Contains(result, "/Dest [4 0 R /XYZ 10 700 0]") || !strings.Contains(result, "/Dest [4 0 R /XYZ 10 650 0]") {
		t.Fatal("bookmark destinations missing")
	}
	if !strings.Contains(result, "/Title <FEFF") {
		t.Fatal("UTF-16 title missing")
	}
	// The nested entry must point to the first bookmark as its parent.
	if !strings.Contains(result, "/Parent 6 0 R") {
		t.Fatal("nested bookmark parent missing")
	}
	if strings.Contains(result, "Ignored") {
		t.Fatal("unmatched bookmark should be skipped")
	}
	xref, err := parsePdfXref(data)
	if err != nil {
		t.Fatalf("incremental xref invalid: %v", err)
	}
	if xref.rootObj != 8 || xref.startxref <= int64(len(original)) {
		t.Fatalf("unexpected xref: %+v", xref)
	}
	// The new catalog must live under its own object number, not override
	// the old catalog's xref entry.
	root := string(pdfObjectBody(data, xref.offsets[xref.rootObj]))
	if !strings.Contains(root, "/Outlines 5 0 R") || !strings.Contains(root, "/PageMode /UseOutlines") {
		t.Fatalf("catalog not updated: %s", root)
	}
	if !bytes.HasPrefix(data[xref.offsets[xref.rootObj]:], []byte("8 0 obj")) {
		t.Fatal("catalog xref entry points to the wrong object header")
	}
	oldCatalog := string(pdfObjectBody(data, xref.offsets[1]))
	if strings.Contains(oldCatalog, "/Outlines") {
		t.Fatalf("original catalog should stay untouched: %s", oldCatalog)
	}
}

func TestAttachPdfBookmarksNoDests(t *testing.T) {
	path := filepath.Join(t.TempDir(), "plain.pdf")
	original := buildStubPdf(t)
	// Replace the Dests reference so the PDF has no named destinations.
	original = bytes.ReplaceAll(original, []byte("/Dests 3 0 R"), []byte("/XXXXS 3 0 R"))
	if err := os.WriteFile(path, original, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := attachPdfBookmarks(path, []ExportBookmark{{ID: "panda-toc-0", Title: "A", Level: 1}}); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(data, original) {
		t.Fatal("PDF without destinations should stay unchanged")
	}
}

func TestAttachPdfBookmarksRealEdge(t *testing.T) {
	edge, err := findEdgeExecutable()
	if err != nil {
		t.Skip("Edge not available")
	}
	dir := t.TempDir()
	htmlPath := filepath.Join(dir, "toc.html")
	pdfPath := filepath.Join(dir, "out.pdf")
	html := `<!doctype html><meta charset="utf-8"><nav class="export-toc">` +
		`<a href="#panda-toc-0">第一章</a><a href="#panda-toc-1">小节</a></nav>` +
		`<div style="break-after:page"><h1><span id="panda-toc-0"></span>第一章</h1></div>` +
		`<h2><span id="panda-toc-1"></span>小节</h2>`
	if err := os.WriteFile(htmlPath, []byte(html), 0o644); err != nil {
		t.Fatal(err)
	}
	htmlURLPath := filepath.ToSlash(htmlPath)
	if runtime.GOOS == "windows" {
		htmlURLPath = "/" + htmlURLPath
	}
	fileURL := (&url.URL{Scheme: "file", Path: htmlURLPath}).String()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	args := []string{
		"--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
		"--no-pdf-header-footer", "--user-data-dir=" + filepath.Join(dir, "profile"),
		"--print-to-pdf=" + pdfPath, fileURL,
	}
	if output, err := exec.CommandContext(ctx, edge, args...).CombinedOutput(); err != nil {
		t.Fatalf("Edge print failed: %v (%s)", err, strings.TrimSpace(string(output)))
	}
	bookmarks := []ExportBookmark{
		{ID: "panda-toc-0", Title: "第一章", Level: 1},
		{ID: "panda-toc-1", Title: "小节", Level: 2},
	}
	payload, _ := json.Marshal(bookmarks)
	if err := (&App{}).attachBookmarks(pdfPath, string(payload)); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(pdfPath)
	if err != nil {
		t.Fatal(err)
	}
	xref, err := parsePdfXref(data)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(data, []byte("/Type /Outlines")) {
		t.Fatal("bookmarks were not attached to the Edge PDF")
	}
	destinations := pdfNamedDestinations(data, xref)
	if len(destinations) != 2 {
		t.Fatalf("destinations = %v", destinations)
	}
	distinctPages := map[int]bool{}
	for _, dest := range destinations {
		pageMatch := regexp.MustCompile(`^\[(\d+) 0 R`).FindStringSubmatch(dest)
		if pageMatch == nil {
			t.Fatalf("unexpected destination: %s", dest)
		}
		pageObj, _ := strconv.Atoi(pageMatch[1])
		distinctPages[pageObj] = true
		body := string(pdfObjectBody(data, xref.offsets[pageObj]))
		if !strings.Contains(body, "/Type /Page") {
			t.Fatalf("destination %d is not a page object", pageObj)
		}
	}
	if len(distinctPages) != 2 {
		t.Fatalf("expected two distinct pages, got %v", distinctPages)
	}
}

type pdfJsOutlineItem struct {
	Title string             `json:"title"`
	Dest  []json.RawMessage  `json:"dest"`
	Items []pdfJsOutlineItem `json:"items"`
}

/** Verify the actual hierarchy read by PDF.js, the engine used by the app's PDF preview. */
func TestAttachPdfBookmarksPdfJsHierarchy(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("node not available")
	}
	pdfjsPath, err := filepath.Abs("../frontend/node_modules/pdfjs-dist/legacy/build/pdf.mjs")
	if err != nil {
		t.Fatal(err)
	}
	workerPath := filepath.Join(filepath.Dir(pdfjsPath), "pdf.worker.mjs")
	if _, err := os.Stat(pdfjsPath); err != nil {
		t.Skip("pdfjs-dist not available")
	}
	toFileURL := func(p string) string {
		slash := filepath.ToSlash(p)
		if runtime.GOOS == "windows" {
			slash = "/" + slash
		}
		return (&url.URL{Scheme: "file", Path: slash}).String()
	}

	dir := t.TempDir()
	path := filepath.Join(dir, "outlined.pdf")
	destNames := []string{"panda-toc-0", "panda-toc-1", "panda-toc-2", "panda-toc-3", "panda-toc-4"}
	if err := os.WriteFile(path, buildStubPdfWithDests(t, destNames), 0o644); err != nil {
		t.Fatal(err)
	}
	bookmarks := []ExportBookmark{
		{ID: "panda-toc-0", Title: "第一章", Level: 1},
		{ID: "panda-toc-1", Title: "小节", Level: 2},
		{ID: "panda-toc-2", Title: "第二章", Level: 1},
		{ID: "panda-toc-3", Title: "二级", Level: 2},
		{ID: "panda-toc-4", Title: "三级", Level: 3},
	}
	if err := attachPdfBookmarks(path, bookmarks); err != nil {
		t.Fatal(err)
	}

	outlineFile := filepath.Join(dir, "outline.json")
	script := `(async () => {
  const fs = await import("fs");
  const pdfjs = await import(process.argv[2]);
  pdfjs.GlobalWorkerOptions.workerSrc = process.argv[3];
  const data = new Uint8Array(fs.readFileSync(process.argv[1]));
  const pdf = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
  const outline = await pdf.getOutline();
  fs.writeFileSync(process.argv[4], JSON.stringify(outline));
})().catch((err) => { console.error(err); process.exit(1); });`
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, node, "-e", script, path, toFileURL(pdfjsPath), toFileURL(workerPath), outlineFile)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("PDF.js outline extraction failed: %v (%s)", err, strings.TrimSpace(string(output)))
	}
	data, err := os.ReadFile(outlineFile)
	if err != nil {
		t.Fatal(err)
	}
	var outline []pdfJsOutlineItem
	if err := json.Unmarshal(data, &outline); err != nil {
		t.Fatalf("invalid PDF.js outline JSON: %v", err)
	}
	assertTitle := func(item pdfJsOutlineItem, want string, wantY float64) {
		t.Helper()
		if item.Title != want {
			t.Fatalf("outline title = %q, want %q", item.Title, want)
		}
		if len(item.Dest) < 5 {
			t.Fatalf("outline %q has unexpected destination: %v", want, item.Dest)
		}
		var y float64
		if err := json.Unmarshal(item.Dest[3], &y); err != nil || y != wantY {
			t.Fatalf("outline %q destination y = %v, want %v", want, y, wantY)
		}
	}
	if len(outline) != 2 {
		t.Fatalf("root outline count = %d, want 2: %s", len(outline), data)
	}
	assertTitle(outline[0], "第一章", 700)
	if len(outline[0].Items) != 1 {
		t.Fatalf("第一章 children = %d, want 1", len(outline[0].Items))
	}
	assertTitle(outline[0].Items[0], "小节", 650)
	assertTitle(outline[1], "第二章", 600)
	if len(outline[1].Items) != 1 {
		t.Fatalf("第二章 children = %d, want 1", len(outline[1].Items))
	}
	assertTitle(outline[1].Items[0], "二级", 550)
	if len(outline[1].Items[0].Items) != 1 {
		t.Fatalf("二级 children = %d, want 1", len(outline[1].Items[0].Items))
	}
	assertTitle(outline[1].Items[0].Items[0], "三级", 500)
}
