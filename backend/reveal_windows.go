//go:build windows

package backend

import (
	"os/exec"
	"path/filepath"
)

// revealInFileManagerOS opens the parent directory and selects the entry.
func revealInFileManagerOS(path string) error {
	abs, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	return exec.Command("explorer.exe", "/select,"+abs).Start()
}
