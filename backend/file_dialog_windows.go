//go:build windows

package backend

import (
	"context"
	"strings"
	"syscall"
	"time"
	"unsafe"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
)

const commonDialogClass = "#32770"

var (
	user32               = windows.NewLazySystemDLL("user32.dll")
	procGetWindowRect    = user32.NewProc("GetWindowRect")
	procSetWindowPos     = user32.NewProc("SetWindowPos")
	procGetSystemMetrics = user32.NewProc("GetSystemMetrics")
)

const (
	swpNoSize     = 0x0001
	swpNoZOrder   = 0x0004
	swpNoActivate = 0x0010

	smXVirtualScreen  = 76
	smYVirtualScreen  = 77
	smCXVirtualScreen = 78
	smCYVirtualScreen = 79
)

type windowRect struct {
	Left   int32
	Top    int32
	Right  int32
	Bottom int32
}

func init() {
	openFileDialog = showCenteredFileDialog
	saveFileDialog = showCenteredSaveDialog
	openDirectoryDialog = showCenteredDirectoryDialog
}

func showCenteredFileDialog(ctx context.Context, options wailsruntime.OpenDialogOptions) (string, error) {
	return showWithDialogPosition(ctx, func() (string, error) {
		return wailsruntime.OpenFileDialog(ctx, options)
	})
}

func showCenteredSaveDialog(ctx context.Context, options wailsruntime.SaveDialogOptions) (string, error) {
	return showWithDialogPosition(ctx, func() (string, error) {
		return wailsruntime.SaveFileDialog(ctx, options)
	})
}

func showCenteredDirectoryDialog(ctx context.Context, options wailsruntime.OpenDialogOptions) (string, error) {
	return showWithDialogPosition(ctx, func() (string, error) {
		return wailsruntime.OpenDirectoryDialog(ctx, options)
	})
}

func showWithDialogPosition(ctx context.Context, show func() (string, error)) (string, error) {
	ownerRect := appWindowRect(ctx, dialogParent())
	done := make(chan struct{})
	go positionDialogWhenVisible(ownerRect, done)
	defer close(done)
	return show()
}

func appWindowRect(ctx context.Context, owner windows.HWND) windowRect {
	if owner != 0 {
		if rect, ok := windowRectOf(owner); ok && rect.Right > rect.Left && rect.Bottom > rect.Top {
			return rect
		}
	}
	x, y := wailsruntime.WindowGetPosition(ctx)
	width, height := wailsruntime.WindowGetSize(ctx)
	return windowRect{
		Left:   int32(x),
		Top:    int32(y),
		Right:  int32(x + width),
		Bottom: int32(y + height),
	}
}

func positionDialogWhenVisible(owner windowRect, done <-chan struct{}) {
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		select {
		case <-done:
			return
		default:
		}
		dialog := findCommonDialog()
		if dialog == 0 {
			time.Sleep(20 * time.Millisecond)
			continue
		}
		placeDialog(owner, dialog)
		// The shell may resize the dialog after it becomes visible.
		time.Sleep(80 * time.Millisecond)
		select {
		case <-done:
			return
		default:
		}
		placeDialog(owner, dialog)
		return
	}
}

func findCommonDialog() windows.HWND {
	var found windows.HWND
	callback := syscall.NewCallback(func(handle uintptr, _ uintptr) uintptr {
		hwnd := windows.HWND(handle)
		if !windows.IsWindowVisible(hwnd) {
			return 1
		}
		var pid uint32
		if _, err := windows.GetWindowThreadProcessId(hwnd, &pid); err != nil || pid != windows.GetCurrentProcessId() {
			return 1
		}
		var name [64]uint16
		count, err := windows.GetClassName(hwnd, &name[0], int32(len(name)))
		if err != nil || count == 0 {
			return 1
		}
		if !strings.EqualFold(windows.UTF16ToString(name[:count]), commonDialogClass) {
			return 1
		}
		found = hwnd
		return 0
	})
	if err := windows.EnumWindows(callback, nil); err != nil {
		return 0
	}
	return found
}

func placeDialog(owner windowRect, dialog windows.HWND) {
	dialogRect, ok := windowRectOf(dialog)
	if !ok {
		return
	}
	width := dialogRect.Right - dialogRect.Left
	height := dialogRect.Bottom - dialogRect.Top
	if width <= 0 || height <= 0 {
		return
	}
	x, y := centeredPosition(owner, dialogRect)
	x, y = clampPosition(x, y, width, height)
	procSetWindowPos.Call(
		uintptr(dialog),
		0,
		uintptr(x),
		uintptr(y),
		0,
		0,
		uintptr(swpNoSize|swpNoZOrder|swpNoActivate),
	)
}

func centeredPosition(owner, dialog windowRect) (int32, int32) {
	return owner.Left + (owner.Right-owner.Left-(dialog.Right-dialog.Left))/2,
		owner.Top + (owner.Bottom-owner.Top-(dialog.Bottom-dialog.Top))/2
}

func clampPosition(x, y, width, height int32) (int32, int32) {
	screenXResult, _, _ := procGetSystemMetrics.Call(smXVirtualScreen)
	screenYResult, _, _ := procGetSystemMetrics.Call(smYVirtualScreen)
	screenWidthResult, _, _ := procGetSystemMetrics.Call(smCXVirtualScreen)
	screenHeightResult, _, _ := procGetSystemMetrics.Call(smCYVirtualScreen)
	screenX := int32(screenXResult)
	screenY := int32(screenYResult)
	screenWidth := int32(screenWidthResult)
	screenHeight := int32(screenHeightResult)
	if screenWidth <= 0 || screenHeight <= 0 {
		return x, y
	}
	if x < screenX {
		x = screenX
	}
	if y < screenY {
		y = screenY
	}
	if x+width > screenX+screenWidth {
		x = screenX + screenWidth - width
	}
	if y+height > screenY+screenHeight {
		y = screenY + screenHeight - height
	}
	return x, y
}

func windowRectOf(hwnd windows.HWND) (windowRect, bool) {
	var rect windowRect
	result, _, _ := procGetWindowRect.Call(uintptr(hwnd), uintptr(unsafe.Pointer(&rect)))
	return rect, result != 0
}
