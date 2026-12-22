package backend

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// ExportBookmark describes one outline entry to write into an exported PDF.
type ExportBookmark struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Level int    `json:"level"`
}

var (
	pdfRootRefRe  = regexp.MustCompile(`/Root\s+(\d+)\s+0\s+R`)
	pdfSizeRe     = regexp.MustCompile(`/Size\s+(\d+)`)
	pdfInfoRefRe  = regexp.MustCompile(`/Info\s+(\d+)\s+0\s+R`)
	pdfPrevRe     = regexp.MustCompile(`/Prev\s+(\d+)`)
	pdfDestsRefRe = regexp.MustCompile(`/Dests\s+(\d+)\s+0\s+R`)
	pdfDestEntry  = regexp.MustCompile(`/([A-Za-z0-9._-]+)\s*\[\s*(\d+)\s+0\s+R\s+/XYZ\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]`)
)

type pdfXref struct {
	offsets   map[int]int64
	rootObj   int
	infoObj   int
	size      int
	startxref int64
}

func parsePdfInt(data []byte, pos int) (int, int, error) {
	for pos < len(data) && isPdfSpace(data[pos]) {
		pos++
	}
	start := pos
	for pos < len(data) && data[pos] >= '0' && data[pos] <= '9' {
		pos++
	}
	if pos == start {
		return 0, pos, errors.New("expected integer in PDF")
	}
	value, err := strconv.Atoi(string(data[start:pos]))
	return value, pos, err
}

func isPdfSpace(b byte) bool {
	return b == ' ' || b == '\n' || b == '\r' || b == '\t' || b == '\f' || b == 0
}

func pdfObjectBody(raw []byte, offset int64) []byte {
	start := int(offset)
	if start < 0 || start >= len(raw) {
		return nil
	}
	end := bytes.Index(raw[start:], []byte("endobj"))
	if end < 0 {
		return raw[start:]
	}
	return raw[start : start+end]
}

/** Parse the classic xref table written by Edge/Chromium headless printing. */
func parsePdfXref(raw []byte) (*pdfXref, error) {
	marker := bytes.LastIndex(raw, []byte("startxref"))
	if marker < 0 {
		return nil, errors.New("PDF startxref not found")
	}
	startxref, _, err := parsePdfInt(raw, marker+len("startxref"))
	if err != nil {
		return nil, fmt.Errorf("invalid PDF startxref: %w", err)
	}
	result := &pdfXref{
		offsets:   map[int]int64{},
		startxref: int64(startxref),
	}
	visited := map[int]bool{}
	current := startxref
	seenTrailer := false
	for current >= 0 && current < len(raw) && !visited[current] {
		visited[current] = true
		pos := current
		for pos < len(raw) && isPdfSpace(raw[pos]) {
			pos++
		}
		if !bytes.HasPrefix(raw[pos:], []byte("xref")) {
			return nil, errors.New("PDF xref table not found")
		}
		pos += len("xref")
		for {
			for pos < len(raw) && isPdfSpace(raw[pos]) {
				pos++
			}
			if bytes.HasPrefix(raw[pos:], []byte("trailer")) {
				pos += len("trailer")
				end := bytes.Index(raw[pos:], []byte("startxref"))
				if end < 0 {
					end = len(raw) - pos
				}
				trailer := string(raw[pos : pos+end])
				// Only the newest trailer is authoritative; older /Prev
				// trailers must not overwrite the current catalog reference.
				if !seenTrailer {
					seenTrailer = true
					if match := pdfRootRefRe.FindStringSubmatch(trailer); match != nil {
						result.rootObj, _ = strconv.Atoi(match[1])
					}
					if match := pdfInfoRefRe.FindStringSubmatch(trailer); match != nil {
						result.infoObj, _ = strconv.Atoi(match[1])
					}
					if match := pdfSizeRe.FindStringSubmatch(trailer); match != nil {
						result.size, _ = strconv.Atoi(match[1])
					}
				}
				current = -1
				if match := pdfPrevRe.FindStringSubmatch(trailer); match != nil {
					current, _ = strconv.Atoi(match[1])
				}
				break
			}
			first, next, err := parsePdfInt(raw, pos)
			if err != nil {
				return nil, fmt.Errorf("invalid PDF xref subsection: %w", err)
			}
			count, next, err := parsePdfInt(raw, next)
			if err != nil {
				return nil, fmt.Errorf("invalid PDF xref subsection count: %w", err)
			}
			pos = next
			for i := 0; i < count; i++ {
				for pos < len(raw) && isPdfSpace(raw[pos]) {
					pos++
				}
				entryStart := pos
				for pos < len(raw) && !isPdfSpace(raw[pos]) {
					pos++
				}
				offset, err := strconv.ParseInt(string(raw[entryStart:pos]), 10, 64)
				if err != nil {
					return nil, fmt.Errorf("invalid PDF xref offset: %w", err)
				}
				for pos < len(raw) && isPdfSpace(raw[pos]) {
					pos++
				}
				for pos < len(raw) && !isPdfSpace(raw[pos]) {
					pos++
				}
				for pos < len(raw) && isPdfSpace(raw[pos]) {
					pos++
				}
				if pos < len(raw) && raw[pos] == 'n' {
					if _, exists := result.offsets[first+i]; !exists {
						result.offsets[first+i] = offset
					}
				}
				for pos < len(raw) && !isPdfSpace(raw[pos]) {
					pos++
				}
			}
		}
	}
	if result.rootObj == 0 || result.offsets[result.rootObj] == 0 {
		return nil, errors.New("PDF catalog object not found")
	}
	return result, nil
}

/** Read Edge's /Dests name tree, mapping HTML fragment ids to PDF destinations. */
func pdfNamedDestinations(raw []byte, xref *pdfXref) map[string]string {
	dests := map[string]string{}
	root := pdfObjectBody(raw, xref.offsets[xref.rootObj])
	match := pdfDestsRefRe.FindStringSubmatch(string(root))
	if match == nil {
		return dests
	}
	destsObj, err := strconv.Atoi(match[1])
	if err != nil {
		return dests
	}
	body := pdfObjectBody(raw, xref.offsets[destsObj])
	for _, entry := range pdfDestEntry.FindAllStringSubmatch(string(body), -1) {
		dests[entry[1]] = fmt.Sprintf("[%s 0 R /XYZ %s %s %s]", entry[2], entry[3], entry[4], entry[5])
	}
	return dests
}

func pdfUTF16Hex(value string) string {
	var builder strings.Builder
	builder.WriteString("<FEFF")
	for _, r := range value {
		if r > 0xFFFF {
			r -= 0x10000
			fmt.Fprintf(&builder, "%04X%04X", 0xD800+(r>>10), 0xDC00+(r&0x3FF))
		} else {
			fmt.Fprintf(&builder, "%04X", r)
		}
	}
	builder.WriteByte('>')
	return builder.String()
}

type pdfBookmarkNode struct {
	objNum   int
	level    int
	parent   int
	dest     string
	children []int
}

/**
 * Append an /Outlines bookmark tree to an Edge-generated PDF using an xref
 * incremental update. Destinations come from the /Dests entries Edge writes
 * for the exported table-of-contents links, so bookmarks land on the exact
 * rendered pages without estimating pagination.
 */
func attachPdfBookmarks(path string, bookmarks []ExportBookmark) error {
	if len(bookmarks) == 0 {
		return nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	xref, err := parsePdfXref(raw)
	if err != nil {
		return err
	}
	dests := pdfNamedDestinations(raw, xref)
	if len(dests) == 0 {
		return nil
	}

	nextObj := xref.size
	if nextObj < 1 {
		nextObj = 1
	}
	outlinesObj := nextObj
	nextObj++

	nodes := make([]*pdfBookmarkNode, 0, len(bookmarks))
	rootChildren := make([]int, 0)
	stack := make([]int, 0)
	ordered := make([]int, 0, len(bookmarks))
	for _, bookmark := range bookmarks {
		dest, ok := dests[bookmark.ID]
		if !ok {
			continue
		}
		level := bookmark.Level
		if level < 1 {
			level = 1
		}
		if level > 6 {
			level = 6
		}
		for len(stack) > 0 && nodes[stack[len(stack)-1]].level >= level {
			stack = stack[:len(stack)-1]
		}
		objNum := nextObj
		nextObj++
		index := len(nodes)
		parentObj := outlinesObj
		if len(stack) > 0 {
			parentIndex := stack[len(stack)-1]
			parentObj = nodes[parentIndex].objNum
			nodes[parentIndex].children = append(nodes[parentIndex].children, index)
		} else {
			rootChildren = append(rootChildren, index)
		}
		nodes = append(nodes, &pdfBookmarkNode{objNum: objNum, level: level, parent: parentObj, dest: dest})
		ordered = append(ordered, index)
		stack = append(stack, index)
	}
	if len(ordered) == 0 {
		return nil
	}
	updatedRootObj := nextObj

	var countDescendants func(int) int
	countDescendants = func(index int) int {
		count := 0
		for _, child := range nodes[index].children {
			count += 1 + countDescendants(child)
		}
		return count
	}

	var objects bytes.Buffer
	if len(raw) > 0 && !isPdfSpace(raw[len(raw)-1]) {
		objects.WriteByte('\n')
	}
	objectOffsets := map[int]int64{}
	writeObj := func(objNum int, body string) {
		objectOffsets[objNum] = int64(len(raw) + objects.Len())
		fmt.Fprintf(&objects, "%d 0 obj\n%s\nendobj\n", objNum, body)
	}

	rootCount := 0
	for _, child := range rootChildren {
		rootCount += 1 + countDescendants(child)
	}
	writeObj(outlinesObj, fmt.Sprintf(
		"<< /Type /Outlines /First %d 0 R /Last %d 0 R /Count %d >>",
		nodes[rootChildren[0]].objNum, nodes[rootChildren[len(rootChildren)-1]].objNum, rootCount,
	))

	// Sibling links must stay within the same parent; chaining in global
	// document order reparents entries across outline levels.
	siblingPrev := map[int]int{}
	siblingNext := map[int]int{}
	linkSiblings := func(list []int) {
		for i, index := range list {
			if i > 0 {
				siblingPrev[index] = list[i-1]
			}
			if i < len(list)-1 {
				siblingNext[index] = list[i+1]
			}
		}
	}
	linkSiblings(rootChildren)
	for _, node := range nodes {
		linkSiblings(node.children)
	}

	for _, index := range ordered {
		node := nodes[index]
		fields := []string{
			fmt.Sprintf("/Title %s", pdfUTF16Hex(bookmarks[index].Title)),
			fmt.Sprintf("/Parent %d 0 R", node.parent),
		}
		if prev, ok := siblingPrev[index]; ok {
			fields = append(fields, fmt.Sprintf("/Prev %d 0 R", nodes[prev].objNum))
		}
		if next, ok := siblingNext[index]; ok {
			fields = append(fields, fmt.Sprintf("/Next %d 0 R", nodes[next].objNum))
		}
		if len(node.children) > 0 {
			fields = append(fields,
				fmt.Sprintf("/First %d 0 R", nodes[node.children[0]].objNum),
				fmt.Sprintf("/Last %d 0 R", nodes[node.children[len(node.children)-1]].objNum),
				fmt.Sprintf("/Count %d", countDescendants(index)),
			)
		}
		fields = append(fields, "/Dest "+node.dest)
		writeObj(node.objNum, "<< "+strings.Join(fields, "\n")+" >>")
	}

	rootBody := string(pdfObjectBody(raw, xref.offsets[xref.rootObj]))
	if index := strings.Index(rootBody, "<<"); index >= 0 {
		rootBody = rootBody[index:]
	}
	rootBody = regexp.MustCompile(`/Outlines\s+\d+\s+0\s+R`).ReplaceAllString(rootBody, "")
	rootBody = regexp.MustCompile(`/PageMode\s+/\w+`).ReplaceAllString(rootBody, "")
	if end := strings.LastIndex(rootBody, ">>"); end >= 0 {
		rootBody = rootBody[:end] + fmt.Sprintf(" /PageMode /UseOutlines /Outlines %d 0 R >>", outlinesObj) + rootBody[end+2:]
	}
	writeObj(updatedRootObj, rootBody)

	objNums := make([]int, 0, len(objectOffsets))
	for num := range objectOffsets {
		objNums = append(objNums, num)
	}
	sort.Ints(objNums)

	xrefStart := len(raw) + objects.Len()
	var xrefBuf bytes.Buffer
	xrefBuf.WriteString("xref\n")
	for pos := 0; pos < len(objNums); {
		end := pos + 1
		for end < len(objNums) && objNums[end] == objNums[end-1]+1 {
			end++
		}
		fmt.Fprintf(&xrefBuf, "%d %d\n", objNums[pos], end-pos)
		for _, num := range objNums[pos:end] {
			fmt.Fprintf(&xrefBuf, "%010d 00000 n \n", objectOffsets[num])
		}
		pos = end
	}
	newSize := xref.size
	for _, num := range objNums {
		if num >= newSize {
			newSize = num + 1
		}
	}
	info := ""
	if xref.infoObj > 0 {
		info = fmt.Sprintf(" /Info %d 0 R", xref.infoObj)
	}
	fmt.Fprintf(&xrefBuf,
		"trailer\n<</Size %d /Root %d 0 R%s /Prev %d>>\nstartxref\n%d\n%%%%EOF\n",
		newSize, updatedRootObj, info, xref.startxref, xrefStart,
	)

	output := append(raw, objects.Bytes()...)
	output = append(output, xrefBuf.Bytes()...)
	return os.WriteFile(path, output, 0o644)
}

/** Parse the bookmark JSON passed by the renderer and attach PDF bookmarks. */
func (a *App) attachBookmarks(path, bookmarksJSON string) error {
	if strings.TrimSpace(bookmarksJSON) == "" || bookmarksJSON == "[]" {
		return nil
	}
	var bookmarks []ExportBookmark
	if err := json.Unmarshal([]byte(bookmarksJSON), &bookmarks); err != nil {
		return fmt.Errorf("invalid PDF bookmark payload: %w", err)
	}
	return attachPdfBookmarks(path, bookmarks)
}
