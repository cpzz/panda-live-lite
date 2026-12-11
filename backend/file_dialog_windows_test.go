//go:build windows

package backend

import "testing"

func TestCenteredPosition(t *testing.T) {
	owner := windowRect{Left: 100, Top: 50, Right: 1100, Bottom: 850}
	dialog := windowRect{Left: 0, Top: 0, Right: 400, Bottom: 300}
	x, y := centeredPosition(owner, dialog)
	if x != 400 || y != 300 {
		t.Errorf("centered position = (%d, %d), want (400, 300)", x, y)
	}
}

func TestClampPositionKeepsDialogOnVirtualScreen(t *testing.T) {
	x, y := clampPosition(-100, -100, 200, 150)
	screenXResult, _, _ := procGetSystemMetrics.Call(smXVirtualScreen)
	screenYResult, _, _ := procGetSystemMetrics.Call(smYVirtualScreen)
	screenX := int32(screenXResult)
	screenY := int32(screenYResult)
	if x < screenX || y < screenY {
		t.Errorf("clamped position = (%d, %d), want >= (%d, %d)", x, y, screenX, screenY)
	}
}
