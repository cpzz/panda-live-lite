//go:build windows

package backend

import (
	"context"
	"fmt"
	"runtime"
	"unsafe"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
)

const (
	taskDialogAllowCancellation = 0x00000008
	taskDialogRelativeToWindow  = 0x00001000
	taskDialogCancelID          = 2
	taskDialogFirstButtonID     = 100
)

type taskDialogButton struct {
	id   int32
	text *uint16
}

// taskDialogConfig mirrors TASKDIALOGCONFIG. The two icon unions are pointer
// sized, so *uint16 is used for both reserved slots.
type taskDialogConfig struct {
	cbSize                  uint32
	hwndParent              windows.HWND
	hInstance               windows.Handle
	dwFlags                 uint32
	dwCommonButtons         uint32
	pszWindowTitle          *uint16
	pszMainIcon             *uint16
	pszMainInstruction      *uint16
	pszContent              *uint16
	cButtons                uint32
	pButtons                *taskDialogButton
	nDefaultButton          int32
	cRadioButtons           uint32
	pRadioButtons           *taskDialogButton
	nDefaultRadioButton     int32
	pszVerificationText     *uint16
	pszExpandedInformation  *uint16
	pszExpandedControlText  *uint16
	pszCollapsedControlText *uint16
	pszFooterIcon           *uint16
	pszFooter               *uint16
	pfCallback              uintptr
	lpCallbackData          uintptr
	cxWidth                 uint32
}

var taskDialogIndirect = windows.NewLazySystemDLL("comctl32.dll").NewProc("TaskDialogIndirect")

// showChoiceDialog uses TaskDialogIndirect because Wails v2 MessageDialog
// ignores custom buttons on Windows and always shows Yes/No.
func showChoiceDialog(ctx context.Context, title, message string, buttons []string, defaultButton string) (string, error) {
	label, err := showTaskChoiceDialog(title, message, buttons, defaultButton)
	if err == nil {
		return label, nil
	}
	return showFallbackChoiceDialog(ctx, title, message, buttons, defaultButton)
}

// dialogParent attaches the dialog to this process' foreground window when
// possible. Binding calls may arrive from a background goroutine, so the
// foreground window is not guaranteed to belong to the app.
func dialogParent() windows.HWND {
	window := windows.GetForegroundWindow()
	if window == 0 {
		return 0
	}
	var pid uint32
	if _, err := windows.GetWindowThreadProcessId(window, &pid); err != nil || pid != windows.GetCurrentProcessId() {
		return 0
	}
	return window
}

func showTaskChoiceDialog(title, message string, buttons []string, defaultButton string) (string, error) {
	if err := taskDialogIndirect.Find(); err != nil {
		return "", err
	}

	dialogButtons := make([]taskDialogButton, len(buttons))
	defaultID := int32(taskDialogFirstButtonID + len(buttons) - 1)
	for index, label := range buttons {
		text, err := windows.UTF16PtrFromString(label)
		if err != nil {
			return "", err
		}
		dialogButtons[index] = taskDialogButton{
			id:   int32(taskDialogFirstButtonID + index),
			text: text,
		}
		if label == defaultButton {
			defaultID = dialogButtons[index].id
		}
	}

	windowTitle, err := windows.UTF16PtrFromString(title)
	if err != nil {
		return "", err
	}
	instruction, err := windows.UTF16PtrFromString(message)
	if err != nil {
		return "", err
	}

	config := taskDialogConfig{
		cbSize:             uint32(unsafe.Sizeof(taskDialogConfig{})),
		hwndParent:         dialogParent(),
		dwFlags:            taskDialogAllowCancellation | taskDialogRelativeToWindow,
		pszWindowTitle:     windowTitle,
		pszMainInstruction: instruction,
		cButtons:           uint32(len(dialogButtons)),
		pButtons:           &dialogButtons[0],
		nDefaultButton:     defaultID,
	}

	// A wrong layout would make TaskDialogIndirect read garbage or reject the call.
	if expected := 20*unsafe.Sizeof(uintptr(0)) + 16; unsafe.Sizeof(config) != expected {
		return "", fmt.Errorf("unexpected TASKDIALOGCONFIG size %d, want %d", unsafe.Sizeof(config), expected)
	}

	var pressed int32
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	result, _, callErr := taskDialogIndirect.Call(
		uintptr(unsafe.Pointer(&config)),
		uintptr(unsafe.Pointer(&pressed)),
		0,
		0,
	)
	if result != 0 {
		if callErr != nil && callErr != windows.ERROR_SUCCESS {
			return "", fmt.Errorf("TaskDialogIndirect failed with HRESULT 0x%08X: %w", result, callErr)
		}
		return "", fmt.Errorf("TaskDialogIndirect failed with HRESULT 0x%08X", result)
	}
	if pressed == taskDialogCancelID {
		return buttons[len(buttons)-1], nil
	}
	for index, button := range dialogButtons {
		if pressed == button.id {
			return buttons[index], nil
		}
	}
	return "", fmt.Errorf("TaskDialogIndirect returned unknown button %d", pressed)
}

func showFallbackChoiceDialog(ctx context.Context, title, message string, buttons []string, defaultButton string) (string, error) {
	// Wails v2 on Windows only honours "no" as MB_DEFBUTTON2. Keep the safe
	// choice focused when TaskDialogIndirect is unavailable.
	fallbackDefault := defaultButton
	if len(buttons) > 1 && defaultButton != buttons[0] {
		fallbackDefault = "no"
	}
	result, err := wailsruntime.MessageDialog(ctx, wailsruntime.MessageDialogOptions{
		Type:          wailsruntime.QuestionDialog,
		Title:         title,
		Message:       message,
		Buttons:       buttons,
		DefaultButton: fallbackDefault,
		CancelButton:  buttons[len(buttons)-1],
	})
	if err != nil {
		return "", err
	}
	return mapMessageDialogResult(result, buttons), nil
}
