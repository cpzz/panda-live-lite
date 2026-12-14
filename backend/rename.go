package backend

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const renameFileExistsPrefix = "E_FILE_EXISTS: "

// invalidNameChars lists characters Windows forbids in file and directory
// names. Rejecting them on all platforms keeps project files portable.
const invalidNameChars = `<>:"|?*`

// RenamePath renames a file or directory in place, returning the new path.
// It rejects invalid names, self-moves and existing targets so a rename never
// clobbers data.
func (a *App) RenamePath(path, newName string) (string, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return "", errors.New("empty path")
	}
	if err := validateRenameName(newName); err != nil {
		return "", err
	}

	absolute := absPath(path)
	if _, err := os.Lstat(absolute); err != nil {
		return "", err
	}
	parent := filepath.Dir(absolute)
	currentName := filepath.Base(absolute)
	if currentName == newName {
		return path, nil
	}
	target := filepath.Join(parent, newName)

	// Case-only renames need a temporary name on case-insensitive file systems
	// (Windows/macOS default), where a direct A -> a rename is a no-op. The
	// target stat below would also resolve to the source on those systems.
	if strings.EqualFold(currentName, newName) {
		temporary := filepath.Join(parent, ".panda-rename-"+newName)
		if _, statErr := os.Lstat(temporary); statErr == nil {
			return "", fmt.Errorf("%s%s", renameFileExistsPrefix, temporary)
		}
		if err := os.Rename(absolute, temporary); err != nil {
			return "", err
		}
		if err := os.Rename(temporary, target); err != nil {
			_ = os.Rename(temporary, absolute)
			return "", err
		}
		return finishRenamePath(path, target), nil
	}

	if _, statErr := os.Lstat(target); statErr == nil {
		return "", fmt.Errorf("%s%s", renameFileExistsPrefix, newName)
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return "", statErr
	}
	if err := os.Rename(absolute, target); err != nil {
		return "", err
	}
	return finishRenamePath(path, target), nil
}

// finishRenamePath preserves the caller's path style for display.
func finishRenamePath(path, target string) string {
	if !filepath.IsAbs(path) {
		if relative, relErr := filepath.Rel(absPath("."), target); relErr == nil {
			return relative
		}
	}
	return target
}

func validateRenameName(name string) error {
	if name == "" {
		return errors.New("empty name")
	}
	if name == "." || name == ".." {
		return errors.New("invalid name")
	}
	if strings.ContainsAny(name, `/\`) {
		return errors.New("name must not contain path separators")
	}
	if strings.ContainsAny(name, invalidNameChars) {
		return errors.New("name contains invalid characters")
	}
	if strings.TrimSpace(name) != name {
		return errors.New("name must not have leading or trailing spaces")
	}
	return nil
}
