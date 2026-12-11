//go:build windows

package backend

import (
	"os/exec"
	"syscall"
)

// CREATE_NO_WINDOW keeps read-only Git commands from flashing a console
// window when the app is launched with a console (for example in dev mode).
const createNoWindow = 0x08000000

func hideGitConsole(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= createNoWindow
}
