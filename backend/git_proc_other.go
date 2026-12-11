//go:build !windows

package backend

import "os/exec"

func hideGitConsole(cmd *exec.Cmd) {}
