package backend

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/gorilla/websocket"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// Platform hooks are variables so tests and OS-specific files can replace them.
var (
	saveFileDialog = wailsruntime.SaveFileDialog
	execCommand    = exec.CommandContext
	findEdge       = findEdgeExecutable
	printPdfCDP    = printPdfWithEdgeCDP
)

const (
	pdfExportTimeout = 60 * time.Second
	cdpStartTimeout  = 20 * time.Second
)

// WriteExportFile writes generated export content to a user-chosen path.
func (a *App) WriteExportFile(path, content string) error {
	if strings.TrimSpace(path) == "" {
		return errors.New("empty export path")
	}
	return os.WriteFile(path, []byte(content), 0o644)
}

// SaveExportFileDialog shows a native Save As dialog for an exported file.
// Returns an empty string when the user cancels.
func (a *App) SaveExportFileDialog(defaultDir, defaultName, extension, filterName string) (string, error) {
	if extension == "" {
		return "", errors.New("empty export extension")
	}
	if filterName == "" {
		filterName = strings.ToUpper(extension) + " files"
	}
	return saveFileDialog(a.ctx, wailsruntime.SaveDialogOptions{
		Title:            localizedDialogTitle("导出文件", "Export file"),
		DefaultDirectory: defaultDir,
		DefaultFilename:  defaultName,
		Filters: []wailsruntime.FileFilter{
			{DisplayName: filterName, Pattern: "*." + strings.TrimPrefix(extension, ".")},
		},
	})
}

// ExportPdf renders standalone HTML to PDF through Edge DevTools Protocol and
// writes the result to the user-chosen path, attaching outline bookmarks when
// provided.
func (a *App) ExportPdf(html, path, bookmarksJSON string) error {
	if strings.TrimSpace(path) == "" {
		return errors.New("empty export path")
	}
	if strings.ToLower(filepath.Ext(path)) != ".pdf" {
		return errors.New("export path must have a .pdf extension")
	}
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	ctx, cancel := context.WithTimeout(baseCtx, pdfExportTimeout)
	defer cancel()

	data, err := printPdfCDP(ctx, html)
	if err != nil {
		return err
	}
	data, err = a.attachBookmarksToPdf(data, bookmarksJSON)
	if err != nil {
		return err
	}
	return writeExportPdf(path, data)
}

func (a *App) attachBookmarksToPdf(data []byte, bookmarksJSON string) ([]byte, error) {
	if strings.TrimSpace(bookmarksJSON) == "" || bookmarksJSON == "[]" {
		return data, nil
	}
	temp, err := os.CreateTemp("", "panda-bookmarks-*.pdf")
	if err != nil {
		return nil, err
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)
	if _, err := temp.Write(data); err != nil {
		_ = temp.Close()
		return nil, err
	}
	if err := temp.Close(); err != nil {
		return nil, err
	}
	if err := a.attachBookmarks(tempPath, bookmarksJSON); err != nil {
		return nil, err
	}
	return os.ReadFile(tempPath)
}

// writeExportPdf writes the PDF to the target path. On Windows, paths longer
// than MAX_PATH fall back to the extended-length prefix so deep folders work.
func writeExportPdf(path string, data []byte) error {
	writeErr := os.WriteFile(path, data, 0o644)
	if writeErr == nil {
		return nil
	}
	if runtime.GOOS == "windows" {
		if long := extendedWindowsPath(path); long != "" {
			if err := os.WriteFile(long, data, 0o644); err == nil {
				return nil
			}
		}
	}
	dir := filepath.Dir(path)
	if info, err := os.Stat(dir); err != nil {
		return fmt.Errorf("export directory is unavailable: %w", err)
	} else if !info.IsDir() {
		return fmt.Errorf("export parent path is not a directory: %s", dir)
	}
	return writeErr
}

func extendedWindowsPath(path string) string {
	if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\?\`) {
		return ""
	}
	clean := filepath.Clean(path)
	if strings.HasPrefix(clean, `\\`) {
		return `\\?\UNC\` + strings.TrimPrefix(clean, `\\`)
	}
	return `\\?\` + clean
}

type cdpTarget struct {
	Type                 string `json:"type"`
	WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
}

type cdpResponse struct {
	ID     int             `json:"id"`
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Message string `json:"message"`
	} `json:"error"`
}

type cdpClient struct {
	conn   *websocket.Conn
	nextID int
}

func (c *cdpClient) call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	c.nextID++
	id := c.nextID
	payload, err := json.Marshal(struct {
		ID     int    `json:"id"`
		Method string `json:"method"`
		Params any    `json:"params,omitempty"`
	}{ID: id, Method: method, Params: params})
	if err != nil {
		return nil, err
	}
	if deadline, ok := ctx.Deadline(); ok {
		_ = c.conn.SetWriteDeadline(deadline)
		defer c.conn.SetWriteDeadline(time.Time{})
	}
	if err := c.conn.WriteMessage(websocket.TextMessage, payload); err != nil {
		return nil, err
	}
	for {
		if deadline, ok := ctx.Deadline(); ok {
			_ = c.conn.SetReadDeadline(deadline)
		}
		_, message, err := c.conn.ReadMessage()
		if err != nil {
			return nil, err
		}
		var resp cdpResponse
		if err := json.Unmarshal(message, &resp); err != nil {
			return nil, err
		}
		if resp.ID != id {
			continue
		}
		if resp.Error != nil {
			return nil, errors.New(resp.Error.Message)
		}
		return resp.Result, nil
	}
}

func (c *cdpClient) printToPDF(ctx context.Context, fileURL string) ([]byte, error) {
	if _, err := c.call(ctx, "Page.enable", nil); err != nil {
		return nil, err
	}
	if _, err := c.call(ctx, "Page.navigate", map[string]any{"url": fileURL}); err != nil {
		return nil, err
	}
	readyDeadline := time.Now().Add(20 * time.Second)
	for {
		result, err := c.call(ctx, "Runtime.evaluate", map[string]any{
			"expression":    `document.readyState === "complete" && document.fonts.status === "loaded"`,
			"returnByValue": true,
		})
		if err != nil {
			return nil, err
		}
		var eval struct {
			Result struct {
				Value bool `json:"value"`
			} `json:"result"`
		}
		if err := json.Unmarshal(result, &eval); err == nil && eval.Result.Value {
			break
		}
		if time.Now().After(readyDeadline) {
			return nil, errors.New("timed out waiting for HTML document to load")
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	result, err := c.call(ctx, "Page.printToPDF", map[string]any{
		"printBackground":     true,
		"displayHeaderFooter": false,
		"preferCSSPageSize":   false,
		"marginTop":           0.4,
		"marginBottom":        0.4,
		"marginLeft":          0.4,
		"marginRight":         0.4,
	})
	if err != nil {
		return nil, fmt.Errorf("CDP Page.printToPDF failed: %w", err)
	}
	var pdf struct {
		Data string `json:"data"`
	}
	if err := json.Unmarshal(result, &pdf); err != nil {
		return nil, err
	}
	data, err := base64.StdEncoding.DecodeString(pdf.Data)
	if err != nil {
		return nil, fmt.Errorf("decode PDF data failed: %w", err)
	}
	if len(data) == 0 {
		return nil, errors.New("CDP Page.printToPDF produced an empty PDF")
	}
	return data, nil
}

// printPdfWithEdgeCDP prints HTML to PDF via Edge DevTools Protocol. Edge only
// receives a short temporary HTML path; the PDF comes back as base64, so user
// save paths never hit Chromium's command-line or MAX_PATH limits.
func printPdfWithEdgeCDP(ctx context.Context, html string) ([]byte, error) {
	edge, err := findEdge()
	if err != nil {
		return nil, err
	}
	htmlFile, err := os.CreateTemp("", "panda-export-*.html")
	if err != nil {
		return nil, err
	}
	htmlPath := htmlFile.Name()
	defer os.Remove(htmlPath)
	if _, err := htmlFile.WriteString(html); err != nil {
		_ = htmlFile.Close()
		return nil, err
	}
	if err := htmlFile.Close(); err != nil {
		return nil, err
	}
	profileDir, err := os.MkdirTemp("", "panda-pdf-profile-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(profileDir)

	args := []string{
		"--headless",
		"--disable-gpu",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-extensions",
		"--disable-background-networking",
		"--remote-debugging-port=0",
		"--user-data-dir=" + profileDir,
		"about:blank",
	}
	cmd := execCommand(ctx, edge, args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start Edge failed: %w", err)
	}
	defer func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	}()

	startCtx, cancel := context.WithTimeout(ctx, cdpStartTimeout)
	defer cancel()
	target, err := waitForEdgePageTarget(startCtx, profileDir)
	if err != nil {
		return nil, fmt.Errorf("connect to Edge DevTools failed: %w%s", err, edgeStderrHint(stderr.String()))
	}
	dialer := websocket.Dialer{HandshakeTimeout: 5 * time.Second}
	conn, _, err := dialer.DialContext(ctx, target.WebSocketDebuggerURL, nil)
	if err != nil {
		return nil, fmt.Errorf("connect to Edge DevTools socket failed: %w%s", err, edgeStderrHint(stderr.String()))
	}
	defer conn.Close()

	client := &cdpClient{conn: conn}
	data, err := client.printToPDF(ctx, htmlFileURL(htmlPath))
	if err != nil {
		return nil, fmt.Errorf("%w%s", err, edgeStderrHint(stderr.String()))
	}
	return data, nil
}

func waitForEdgePageTarget(ctx context.Context, profileDir string) (cdpTarget, error) {
	client := &http.Client{Timeout: 2 * time.Second}
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return cdpTarget{}, ctx.Err()
		case <-ticker.C:
			portBytes, err := os.ReadFile(filepath.Join(profileDir, "DevToolsActivePort"))
			if err != nil {
				continue
			}
			port := strings.TrimSpace(strings.SplitN(string(portBytes), "\n", 2)[0])
			if port == "" {
				continue
			}
			resp, err := client.Get("http://127.0.0.1:" + port + "/json/list")
			if err != nil {
				continue
			}
			var targets []cdpTarget
			err = json.NewDecoder(resp.Body).Decode(&targets)
			_ = resp.Body.Close()
			if err != nil {
				continue
			}
			for _, target := range targets {
				if target.Type == "page" && target.WebSocketDebuggerURL != "" {
					return target, nil
				}
			}
		}
	}
}

func htmlFileURL(htmlPath string) string {
	slashPath := filepath.ToSlash(htmlPath)
	if runtime.GOOS == "windows" {
		slashPath = "/" + slashPath
	}
	return (&url.URL{Scheme: "file", Path: slashPath}).String()
}

func edgeStderrHint(stderr string) string {
	var hints []string
	for _, line := range strings.Split(stderr, "\n") {
		if strings.Contains(line, "Failed to write file") || strings.Contains(line, "DevTools") {
			hints = append(hints, strings.TrimSpace(line))
		}
	}
	if len(hints) == 0 {
		return ""
	}
	return ": " + strings.Join(hints, "; ")
}

// findEdgeExecutable resolves the system Edge binary used by WebView2.
func findEdgeExecutable() (string, error) {
	if override := os.Getenv("PANDA_EDGE_PATH"); override != "" && isRegularFile(override) {
		return override, nil
	}
	if runtime.GOOS == "windows" {
		for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
			base := os.Getenv(env)
			if base == "" {
				continue
			}
			candidate := filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe")
			if isRegularFile(candidate) {
				return candidate, nil
			}
		}
	}
	for _, name := range []string{"msedge", "microsoft-edge", "chromium", "google-chrome"} {
		if path, err := exec.LookPath(name); err == nil {
			return path, nil
		}
	}
	return "", errors.New("Microsoft Edge executable not found")
}

func isRegularFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}
