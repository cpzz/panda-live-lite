//go:build !windows

package backend

import (
	"os/exec"
	"path/filepath"
	goruntime "runtime"
)

// revealInFileManagerOS opens the parent directory; macOS also selects the entry.
func revealInFileManagerOS(path string) error {
	abs, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	if goruntime.GOOS == "darwin" {
		return exec.Command("open", "-R", abs).Start()
	}
	return exec.Command("xdg-open", filepath.Dir(abs)).Start()
}
