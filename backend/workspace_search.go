package backend

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Safe upper bounds so a workspace-wide search cannot scan an unbounded tree
// or return a response too large for the renderer.
const (
	workspaceSearchMaxFileBytes = 2 << 20 // 2 MiB per file
	workspaceSearchMaxFiles     = 20000
	workspaceSearchMaxHits      = 500
	workspaceSearchMaxMatches   = 50 // per file
	workspaceSearchSniffBytes   = 8192
)

// WorkspaceSearchRequest describes one workspace file/content search.
// Roots limits the search to selected folders; an empty list means all roots.
type WorkspaceSearchRequest struct {
	Roots         []string `json:"roots"`
	Query         string   `json:"query"`
	CaseSensitive bool     `json:"caseSensitive"`
	WholeWord     bool     `json:"wholeWord"`
	Regex         bool     `json:"regex"`
	NamesOnly     bool     `json:"namesOnly"`
	ContentOnly   bool     `json:"contentOnly"`
}

// WorkspaceSearchMatch is one line hit. Column and Length are rune offsets
// within Line so the renderer can highlight by character index.
type WorkspaceSearchMatch struct {
	Line   int    `json:"line"`
	Column int    `json:"column"`
	Length int    `json:"length"`
	Text   string `json:"text"`
}

// WorkspaceSearchHit groups matches by file. NameHit is true when the file
// name matched the query; Matches carries content hits.
type WorkspaceSearchHit struct {
	Path    string                 `json:"path"`
	NameHit bool                   `json:"nameHit"`
	Matches []WorkspaceSearchMatch `json:"matches"`
}

// WorkspaceSearchResult is the batched response for a search request.
type WorkspaceSearchResult struct {
	Hits      []WorkspaceSearchHit `json:"hits"`
	Truncated bool                 `json:"truncated"`
}

// buildSearchPattern compiles the query into a matcher. A nil pattern means an
// empty query (no search); an error means an invalid user regex.
func buildSearchPattern(req WorkspaceSearchRequest) (*regexp.Regexp, error) {
	if strings.TrimSpace(req.Query) == "" {
		return nil, nil
	}
	body := req.Query
	if !req.Regex {
		body = regexp.QuoteMeta(body)
	}
	if !req.CaseSensitive {
		body = "(?i)" + body
	}
	re, err := regexp.Compile(body)
	if err != nil {
		return nil, err
	}
	return re, nil
}

// isWordRune reports whether a rune counts as a word character for whole-word
// matching, matching the renderer's Unicode letter/digit/underscore rule.
func isWordRune(r rune) bool {
	return r == '_' || unicode.IsLetter(r) || unicode.IsDigit(r)
}

// allMatchIndexes returns every match span in text, optionally restricted to
// whole words by checking the neighbouring runes.
func allMatchIndexes(re *regexp.Regexp, text string, wholeWord bool) [][2]int {
	raw := re.FindAllStringIndex(text, -1)
	if !wholeWord {
		result := make([][2]int, 0, len(raw))
		for _, span := range raw {
			result = append(result, [2]int{span[0], span[1]})
		}
		return result
	}
	result := make([][2]int, 0, len(raw))
	for _, span := range raw {
		start, end := span[0], span[1]
		if start > 0 {
			prev, _ := utf8.DecodeLastRuneInString(text[:start])
			if isWordRune(prev) {
				continue
			}
		}
		if end < len(text) {
			next, _ := utf8.DecodeRuneInString(text[end:])
			if isWordRune(next) {
				continue
			}
		}
		result = append(result, [2]int{start, end})
	}
	return result
}

// runeOffset converts a byte offset to a rune offset within text.
func runeOffset(text string, byteOffset int) int {
	if byteOffset <= 0 {
		return 0
	}
	if byteOffset > len(text) {
		byteOffset = len(text)
	}
	return utf8.RuneCountInString(text[:byteOffset])
}

// looksBinary reports whether a file's leading bytes indicate binary content.
func looksBinary(data []byte) bool {
	limit := len(data)
	if limit > workspaceSearchSniffBytes {
		limit = workspaceSearchSniffBytes
	}
	for _, b := range data[:limit] {
		if b == 0 {
			return true
		}
	}
	return false
}

// searchRoots resolves the requested roots. An empty request uses every
// workspace folder supplied by the renderer, deduplicated and cleaned.
func searchRoots(requested, workspacePaths []string) []string {
	source := requested
	if len(source) == 0 {
		source = workspacePaths
	}
	seen := make(map[string]bool, len(source))
	roots := make([]string, 0, len(source))
	for _, raw := range source {
		path := filepath.Clean(raw)
		if path == "" || path == "." || seen[path] {
			continue
		}
		if info, err := os.Stat(path); err != nil || !info.IsDir() {
			continue
		}
		seen[path] = true
		roots = append(roots, path)
	}
	return roots
}

// SearchWorkspace searches file names and file contents across the selected
// workspace roots. Roots and all filter values are carried in one request
// struct so Wails generates a single, stable binding.
func (a *App) SearchWorkspace(req WorkspaceSearchRequest, workspacePaths []string) (WorkspaceSearchResult, error) {
	result := WorkspaceSearchResult{Hits: make([]WorkspaceSearchHit, 0)}
	re, err := buildSearchPattern(req)
	if err != nil {
		return result, err
	}
	if re == nil {
		return result, nil
	}
	roots := searchRoots(req.Roots, workspacePaths)
	if len(roots) == 0 {
		return result, nil
	}

	searchName := !req.ContentOnly || req.NamesOnly
	searchContent := !req.NamesOnly || req.ContentOnly
	filesScanned := 0

	stop := false
	for _, root := range roots {
		if stop || len(result.Hits) >= workspaceSearchMaxHits {
			result.Truncated = true
			break
		}
		_ = filepath.WalkDir(root, func(path string, entry os.DirEntry, walkErr error) error {
			if stop {
				return filepath.SkipDir
			}
			if walkErr != nil {
				return nil
			}
			if len(result.Hits) >= workspaceSearchMaxHits {
				result.Truncated = true
				stop = true
				return filepath.SkipDir
			}
			if entry.IsDir() {
				name := entry.Name()
				if path != root && (strings.HasPrefix(name, ".") || skipWorkspaceDirectory(name)) {
					return filepath.SkipDir
				}
				return nil
			}
			if filesScanned >= workspaceSearchMaxFiles {
				result.Truncated = true
				stop = true
				return filepath.SkipDir
			}
			filesScanned++

			nameHit := false
			if searchName && len(allMatchIndexes(re, entry.Name(), req.WholeWord)) > 0 {
				nameHit = true
			}
			matches := make([]WorkspaceSearchMatch, 0)
			if searchContent {
				info, infoErr := entry.Info()
				if infoErr == nil && info.Size() > workspaceSearchMaxFileBytes {
					result.Truncated = true
					return nil
				}
				data, readErr := os.ReadFile(path)
				if readErr == nil && !looksBinary(data) {
					matches = searchLines(re, string(data), req.WholeWord)
				}
			}
			if nameHit || len(matches) > 0 {
				result.Hits = append(result.Hits, WorkspaceSearchHit{
					Path:    filepath.ToSlash(path),
					NameHit: nameHit,
					Matches: matches,
				})
			}
			return nil
		})
	}

	sort.Slice(result.Hits, func(i, j int) bool {
		return result.Hits[i].Path < result.Hits[j].Path
	})
	return result, nil
}

// searchLines scans each line of content and collects match spans, capping the
// number of returned matches so a single dense file cannot dominate the result.
func searchLines(re *regexp.Regexp, content string, wholeWord bool) []WorkspaceSearchMatch {
	matches := make([]WorkspaceSearchMatch, 0)
	lines := strings.Split(content, "\n")
	for index, line := range lines {
		line = strings.TrimSuffix(line, "\r")
		spans := allMatchIndexes(re, line, wholeWord)
		for _, span := range spans {
			if len(matches) >= workspaceSearchMaxMatches {
				return matches
			}
			matches = append(matches, WorkspaceSearchMatch{
				Line:   index + 1,
				Column: runeOffset(line, span[0]),
				Length: utf8.RuneCountInString(line[span[0]:span[1]]),
				Text:   line,
			})
		}
	}
	return matches
}
