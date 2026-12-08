//go:build windows

package backend

import (
	"testing"
	"unsafe"
)

func TestTaskDialogStructLayout(t *testing.T) {
	// TASKDIALOGCONFIG has 16 pointer-sized fields, 8 int fields and four
	// 4-byte padding slots on 64-bit Windows.
	expectedConfig := 20*unsafe.Sizeof(uintptr(0)) + 16
	if got := unsafe.Sizeof(taskDialogConfig{}); got != expectedConfig {
		t.Errorf("taskDialogConfig size = %d, want %d", got, expectedConfig)
	}
	// TASKDIALOG_BUTTON is an int followed by a pointer.
	expectedButton := 2 * unsafe.Sizeof(uintptr(0))
	if got := unsafe.Sizeof(taskDialogButton{}); got != expectedButton {
		t.Errorf("taskDialogButton size = %d, want %d", got, expectedButton)
	}
}
