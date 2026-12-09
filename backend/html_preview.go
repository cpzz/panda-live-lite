package backend

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const htmlPreviewInjectScript = `(function () {
  "use strict";
  var P = "panda-lite:html-preview:";
  var READY = P + "ready", GESTURE = P + "gesture", APPLY = P + "apply";
  var FIT_REQ = P + "fit-width-request", FIT_RES = P + "fit-width-result";
  var NAV = P + "navigate", THEME = P + "theme", MIN = 30, MAX = 1000;
  // Apply only the data-theme attribute; documents without matching styles are
  // unaffected, while self-contained dark-theme pages can follow the app theme.
  function applyTheme(value) {
    var theme = value === "dark" ? "dark" : "light";
    try {
      document.documentElement.setAttribute("data-theme", theme);
      if (document.body) document.body.setAttribute("data-theme", theme);
    } catch (e) {}
  }
  function send(type, extra) {
    try {
      var msg = { type: type };
      if (extra) for (var k in extra) msg[k] = extra[k];
      window.parent.postMessage(msg, "*");
    } catch (e) {}
  }
  var fitWidth = false, fitAvail = -1, fitFrame = 0;
  function setZoom(v) { document.documentElement.style.zoom = String(v / 100); }
  function apply(v) {
    fitWidth = false;
    fitAvail = -1;
    var n = Number(v);
    setZoom(Math.min(MAX, Math.max(MIN, isFinite(n) ? n : 100)));
  }
  function measureContentWidth() {
    var body = document.body;
    if (!body) return document.documentElement.scrollWidth;
    var width = body.style.getPropertyValue("width");
    var priority = body.style.getPropertyPriority("width");
    body.style.setProperty("width", "fit-content", "important");
    var style = getComputedStyle(body);
    var result = body.scrollWidth + (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0);
    if (width) body.style.setProperty("width", width, priority);
    else body.style.removeProperty("width");
    return result > 0 ? result : document.documentElement.scrollWidth;
  }
  function doFitWidth(force) {
    fitWidth = true;
    var avail = document.documentElement.clientWidth;
    if (!force && avail === fitAvail) return;
    fitAvail = avail;
    document.documentElement.style.zoom = "";
    var content = measureContentWidth();
    var percent = 100;
    if (content > 0 && avail > 0) percent = Math.min(MAX, Math.max(MIN, (avail / content) * 100));
    setZoom(percent);
    send(FIT_RES, { zoom: percent });
  }
  function scheduleFitWidth(force) {
    if (!fitWidth) return;
    if (window.cancelAnimationFrame) cancelAnimationFrame(fitFrame);
    fitFrame = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 0); })(function () { doFitWidth(force); });
  }
  document.addEventListener("click", function (event) {
    var target = event.target;
    if (!target || target.nodeType !== 1) target = target && target.parentElement;
    if (!target || !target.closest) return;
    var anchor = target.closest("a[href], area[href]");
    if (!anchor) return;
    var href = anchor.getAttribute("href") || "";
    if (!href) return;
    var absolute;
    try { absolute = new URL(href, document.baseURI); } catch (e) { return; }
    if (absolute.protocol !== "http:" && absolute.protocol !== "https:" && absolute.protocol !== "mailto:") return;
    if (absolute.origin === window.location.origin) return;
    event.preventDefault();
    send(NAV, { href: absolute.href });
  }, true);
  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === APPLY) apply(data.zoom);
    else if (data.type === FIT_REQ) doFitWidth();
    else if (data.type === THEME) applyTheme(data.theme);
  });
  window.addEventListener("resize", function () { scheduleFitWidth(false); });
  window.addEventListener("load", function () { scheduleFitWidth(true); });
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(function () { scheduleFitWidth(false); }).observe(document.documentElement);
  }
  window.addEventListener("wheel", function (event) {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    send(GESTURE, { action: event.deltaY < 0 ? "in" : "out" });
  }, { passive: false });
  window.addEventListener("keydown", function (event) {
    if (!(event.ctrlKey || event.metaKey)) return;
    var key = event.key;
    if (key === "=" || key === "+") { event.preventDefault(); send(GESTURE, { action: "in" }); }
    else if (key === "-" || key === "_") { event.preventDefault(); send(GESTURE, { action: "out" }); }
    else if (key === "0") { event.preventDefault(); send(GESTURE, { action: "reset" }); }
  });
  send(READY);
})();`

const htmlPreviewFindStyle = "<style>.panda-lite-html-find{background:#ffe08a;color:#111;border-radius:2px;}" +
	".panda-lite-html-find-active{background:#ff9f43;color:#111;outline:1px solid #d97706;}</style>"

// buildHtmlPreviewDoc injects the zoom bridge before a closing body/html tag,
// or appends it for fragments. The script keeps relative resource URLs intact.
// XML documents wrap the script in CDATA so operators like && stay well formed.
func buildHtmlPreviewDoc(source string) string {
	return injectHtmlPreviewScript(source, false)
}

func buildXhtmlPreviewDoc(source string) string {
	return injectHtmlPreviewScript(source, true)
}

func injectHtmlPreviewScript(source string, xml bool) string {
	body := htmlPreviewInjectScript
	if xml {
		body = "//<![CDATA[\n" + body + "\n//]]>"
	}
	script := htmlPreviewFindStyle + "<script>" + body + "</script>"
	lowered := strings.ToLower(source)
	if index := strings.LastIndex(lowered, "</body"); index >= 0 {
		return source[:index] + script + source[index:]
	}
	if index := strings.LastIndex(lowered, "</html"); index >= 0 {
		return source[:index] + script + source[index:]
	}
	return source + script
}

var htmlPreviewMIME = map[string]string{
	".html":  "text/html; charset=utf-8",
	".htm":   "text/html; charset=utf-8",
	".xhtml": "application/xhtml+xml; charset=utf-8",
	".xml":   "application/xml; charset=utf-8",
	".txt":   "text/plain; charset=utf-8",
	".map":   "application/json; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".mjs":   "text/javascript; charset=utf-8",
	".json":  "application/json; charset=utf-8",
	".wasm":  "application/wasm",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".gif":   "image/gif",
	".webp":  "image/webp",
	".ico":   "image/x-icon",
	".svg":   "image/svg+xml",
	".css":   "text/css; charset=utf-8",
	".woff":  "font/woff",
	".woff2": "font/woff2",
	".ttf":   "font/ttf",
}

// htmlPreviewSession serves one document over a loopback HTTP server rooted at
// the document directory. The entry file is served from in-memory content so
// unsaved edits are visible immediately; other files come from disk.
type htmlPreviewSession struct {
	id        string
	entryName string
	root      string
	realRoot  string
	content   string
	mu        sync.RWMutex
	listener  net.Listener
	server    *http.Server
}

// HtmlPreviewResult is the iframe source for an opened HTML preview session.
type HtmlPreviewResult struct {
	ID  string `json:"id"`
	URL string `json:"url"`
}

func randomSessionID() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func writeHtmlResponse(w http.ResponseWriter, status int, body []byte, contentType string) {
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", fmt.Sprint(len(body)))
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

func isPathInside(root, candidate string) bool {
	relative, err := filepath.Rel(root, candidate)
	if err != nil {
		return false
	}
	return relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator))
}

func (s *htmlPreviewSession) currentContent() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.content
}

func (s *htmlPreviewSession) update(content string) {
	s.mu.Lock()
	s.content = content
	s.mu.Unlock()
}

func (s *htmlPreviewSession) handle(w http.ResponseWriter, request *http.Request) {
	raw := strings.SplitN(request.URL.Path, "?", 2)[0]
	// net/http already percent-decodes URL.Path.
	relative := strings.TrimPrefix(raw, "/")
	if relative == "" {
		relative = s.entryName
	}
	if relative == s.entryName {
		if isXhtmlPath(s.entryName) {
			body := buildXhtmlPreviewDoc(s.currentContent())
			writeHtmlResponse(w, http.StatusOK, []byte(body), "application/xhtml+xml; charset=utf-8")
			return
		}
		body := buildHtmlPreviewDoc(s.currentContent())
		writeHtmlResponse(w, http.StatusOK, []byte(body), "text/html; charset=utf-8")
		return
	}
	target := filepath.Clean(filepath.Join(s.root, filepath.FromSlash(relative)))
	if !isPathInside(s.root, target) {
		writeHtmlResponse(w, http.StatusForbidden, []byte("Path outside preview root"), "text/plain; charset=utf-8")
		return
	}
	real, err := filepath.EvalSymlinks(target)
	if err != nil || !isPathInside(s.realRoot, real) {
		writeHtmlResponse(w, http.StatusNotFound, []byte("Not found"), "text/plain; charset=utf-8")
		return
	}
	info, err := os.Stat(real)
	if err != nil || info.IsDir() {
		writeHtmlResponse(w, http.StatusNotFound, []byte("Not found"), "text/plain; charset=utf-8")
		return
	}
	contentType := htmlPreviewMIME[strings.ToLower(filepath.Ext(real))]
	if contentType == "" {
		contentType = mime.TypeByExtension(strings.ToLower(filepath.Ext(real)))
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	body, err := os.ReadFile(real)
	if err != nil {
		writeHtmlResponse(w, http.StatusNotFound, []byte("Not found"), "text/plain; charset=utf-8")
		return
	}
	if strings.HasPrefix(contentType, "text/html") {
		body = []byte(buildHtmlPreviewDoc(string(body)))
	} else if strings.HasPrefix(contentType, "application/xhtml+xml") {
		body = []byte(buildXhtmlPreviewDoc(string(body)))
	}
	writeHtmlResponse(w, http.StatusOK, body, contentType)
}

func (s *htmlPreviewSession) close() {
	_ = s.server.Close()
}

func isXhtmlPath(path string) bool {
	return strings.EqualFold(filepath.Ext(path), ".xhtml")
}

func isHtmlPath(path string) bool {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".html", ".htm", ".xhtml":
		return true
	default:
		return false
	}
}

// OpenHtmlPreview starts a loopback server for one HTML document.
func (a *App) OpenHtmlPreview(path, content string) (HtmlPreviewResult, error) {
	if !isHtmlPath(path) || !isShikiPath(path) {
		return HtmlPreviewResult{}, errors.New("unsupported html file")
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return HtmlPreviewResult{}, err
	}
	root := filepath.Dir(absolute)
	realRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		return HtmlPreviewResult{}, err
	}
	id, err := randomSessionID()
	if err != nil {
		return HtmlPreviewResult{}, err
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return HtmlPreviewResult{}, err
	}
	session := &htmlPreviewSession{
		id:        id,
		entryName: filepath.Base(absolute),
		root:      root,
		realRoot:  realRoot,
		content:   content,
		listener:  listener,
	}
	session.server = &http.Server{Handler: http.HandlerFunc(session.handle)}
	go func() { _ = session.server.Serve(listener) }()

	a.mu.Lock()
	if a.htmlPreviews == nil {
		a.htmlPreviews = make(map[string]*htmlPreviewSession)
	}
	a.htmlPreviews[id] = session
	a.mu.Unlock()

	address := listener.Addr().String()
	return HtmlPreviewResult{ID: id, URL: "http://" + address + "/" + url.PathEscape(session.entryName)}, nil
}

// UpdateHtmlPreview replaces the in-memory entry content for an open session.
func (a *App) UpdateHtmlPreview(id, content string) error {
	a.mu.Lock()
	session := a.htmlPreviews[id]
	a.mu.Unlock()
	if session == nil {
		return errors.New("unknown html preview session")
	}
	session.update(content)
	return nil
}

// CloseHtmlPreview stops one session; unknown ids are ignored.
func (a *App) CloseHtmlPreview(id string) {
	a.mu.Lock()
	session := a.htmlPreviews[id]
	delete(a.htmlPreviews, id)
	a.mu.Unlock()
	if session != nil {
		session.close()
	}
}

// closeAllHtmlPreviews releases every loopback listener.
func (a *App) closeAllHtmlPreviews() {
	a.mu.Lock()
	sessions := a.htmlPreviews
	a.htmlPreviews = nil
	a.mu.Unlock()
	for _, session := range sessions {
		session.close()
	}
}
