package backend

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

// Error prefixes the renderer matches on to tell a conflict from a failure.
const (
	errFileChanged         = "E_FILE_CHANGED: "
	errEncodingUnsupported = "E_ENCODING_UNSUPPORTED: "
	errFileExists          = "E_FILE_EXISTS: "
)

// MarkdownDocument is the editing view of a Markdown file: line-ending
// normalized text plus the metadata needed to write it back unchanged.
type MarkdownDocument struct {
	Content    string `json:"content"`
	Hash       string `json:"hash"`
	Eol        string `json:"eol"`
	Bom        bool   `json:"bom"`
	Encoding   string `json:"encoding"`
	ReadOnly   bool   `json:"readOnly"`
	Size       int64  `json:"size"`
	ModifiedAt int64  `json:"modifiedAt"`
}

// WriteResult reports the on-disk state after a successful write.
type WriteResult struct {
	Hash       string `json:"hash"`
	Size       int64  `json:"size"`
	ModifiedAt int64  `json:"modifiedAt"`
}

// decodedText holds text normalized to LF along with how it was encoded.
type decodedText struct {
	Content  string
	Eol      string
	Bom      bool
	Encoding string
	ReadOnly bool
}

// decodeTextBytes normalizes line endings to LF so the editor only ever sees
// "\n". Encodings that cannot be written back byte-for-byte are read-only.
func decodeTextBytes(data []byte) decodedText {
	result := decodedText{Eol: "lf"}
	switch {
	case len(data) >= 3 && data[0] == 0xef && data[1] == 0xbb && data[2] == 0xbf:
		result.Encoding = "utf-8-bom"
		result.Bom = true
		result.Content = string(data[3:])
	case len(data) >= 2 && data[0] == 0xff && data[1] == 0xfe:
		result.Encoding = "utf-16le"
		result.ReadOnly = true
		result.Content = decodeUTF16(data[2:], true)
	case len(data) >= 2 && data[0] == 0xfe && data[1] == 0xff:
		result.Encoding = "utf-16be"
		result.ReadOnly = true
		result.Content = decodeUTF16(data[2:], false)
	case utf8.Valid(data):
		result.Encoding = "utf-8"
		result.Content = string(data)
	default:
		result.Encoding = "unknown"
		result.ReadOnly = true
		result.Content = strings.ToValidUTF8(string(data), "")
	}
	if strings.Contains(result.Content, "\r\n") {
		result.Eol = "crlf"
	}
	result.Content = strings.ReplaceAll(result.Content, "\r\n", "\n")
	result.Content = strings.ReplaceAll(result.Content, "\r", "\n")
	return result
}

func decodeUTF16(data []byte, littleEndian bool) string {
	units := make([]uint16, 0, len(data)/2)
	for i := 0; i+1 < len(data); i += 2 {
		if littleEndian {
			units = append(units, uint16(data[i])|uint16(data[i+1])<<8)
		} else {
			units = append(units, uint16(data[i])<<8|uint16(data[i+1]))
		}
	}
	return string(utf16.Decode(units))
}

// encodeTextBytes is the inverse of decodeTextBytes for the encodings this app
// is allowed to write.
func encodeTextBytes(content, eol string, bom bool) []byte {
	normalized := strings.ReplaceAll(content, "\r\n", "\n")
	normalized = strings.ReplaceAll(normalized, "\r", "\n")
	if eol == "crlf" {
		normalized = strings.ReplaceAll(normalized, "\n", "\r\n")
	}
	if bom {
		normalized = "\ufeff" + normalized
	}
	return []byte(normalized)
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// atomicWrite replaces path via a temporary file so a failed write cannot leave
// a truncated document behind.
func atomicWrite(path string, data []byte) error {
	temp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	tempName := temp.Name()
	defer os.Remove(tempName)
	if _, err = temp.Write(data); err != nil {
		temp.Close()
		return err
	}
	if err = temp.Close(); err != nil {
		return err
	}
	if info, err := os.Stat(path); err == nil {
		// CreateTemp creates 0600; keep the document's own permissions instead.
		if err = os.Chmod(tempName, info.Mode().Perm()); err != nil {
			return err
		}
	}
	return os.Rename(tempName, path)
}

// ReadMarkdownDocument reads a supported text file for editing and reports how
// to write it back unchanged.
func (a *App) ReadMarkdownDocument(path string) (MarkdownDocument, error) {
	if !isEditableTextPath(path) {
		return MarkdownDocument{}, errors.New("only text files are supported")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return MarkdownDocument{}, err
	}
	info, err := os.Stat(path)
	if err != nil {
		return MarkdownDocument{}, err
	}
	decoded := decodeTextBytes(data)
	return MarkdownDocument{
		Content:    decoded.Content,
		Hash:       sha256Hex(data),
		Eol:        decoded.Eol,
		Bom:        decoded.Bom,
		Encoding:   decoded.Encoding,
		ReadOnly:   decoded.ReadOnly,
		Size:       info.Size(),
		ModifiedAt: info.ModTime().UnixMilli(),
	}, nil
}

// CreateDocument creates a new empty editable text file at path. Creation is
// exclusive so an existing document can never be clobbered by a new-document
// action; the renderer reports E_FILE_EXISTS and lets the user pick another name.
func (a *App) CreateDocument(path string) (WriteResult, error) {
	if !isEditableTextPath(path) {
		return WriteResult{}, errors.New("only text files are supported")
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if err != nil {
		if errors.Is(err, os.ErrExist) {
			return WriteResult{}, errors.New(errFileExists + "file already exists")
		}
		return WriteResult{}, err
	}
	if err := file.Close(); err != nil {
		return WriteResult{}, err
	}
	info, err := os.Stat(path)
	if err != nil {
		return WriteResult{}, err
	}
	return WriteResult{
		Hash:       sha256Hex(nil),
		Size:       0,
		ModifiedAt: info.ModTime().UnixMilli(),
	}, nil
}

// WriteMarkdownDocument replaces a supported text file with content. baseHash is the hash of the
// bytes the editor loaded; when it no longer matches the file on disk another
// program wrote in the meantime, so the write is refused and the renderer asks
// the user whether to overwrite. An empty eol keeps the detected line ending.
func (a *App) WriteMarkdownDocument(path, content, baseHash, eol string) (WriteResult, error) {
	if !isEditableTextPath(path) {
		return WriteResult{}, errors.New("only text files are supported")
	}
	existing, readErr := os.ReadFile(path)
	hasExisting := readErr == nil
	if readErr != nil && !errors.Is(readErr, os.ErrNotExist) {
		return WriteResult{}, readErr
	}
	if baseHash != "" {
		if !hasExisting {
			return WriteResult{}, errors.New(errFileChanged + "file was deleted externally")
		}
		if sha256Hex(existing) != baseHash {
			return WriteResult{}, errors.New(errFileChanged + "file was modified externally")
		}
	}
	decoded := decodedText{}
	if hasExisting {
		decoded = decodeTextBytes(existing)
		if decoded.ReadOnly {
			return WriteResult{}, errors.New(errEncodingUnsupported + decoded.Encoding)
		}
	}
	if eol == "" {
		eol = decoded.Eol
	}
	if eol != "crlf" {
		eol = "lf"
	}
	data := encodeTextBytes(content, eol, decoded.Bom)
	if err := atomicWrite(path, data); err != nil {
		return WriteResult{}, err
	}
	info, err := os.Stat(path)
	if err != nil {
		return WriteResult{}, err
	}
	return WriteResult{
		Hash:       sha256Hex(data),
		Size:       info.Size(),
		ModifiedAt: info.ModTime().UnixMilli(),
	}, nil
}
