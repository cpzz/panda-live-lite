//go:build !windows

package backend

import (
	"context"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// showChoiceDialog uses the Wails dialog on platforms where it returns the
// selected button label instead of Yes/No.
func showChoiceDialog(ctx context.Context, title, message string, buttons []string, defaultButton string) (string, error) {
	result, err := wailsruntime.MessageDialog(ctx, wailsruntime.MessageDialogOptions{
		Type:          wailsruntime.QuestionDialog,
		Title:         title,
		Message:       message,
		Buttons:       buttons,
		DefaultButton: defaultButton,
		CancelButton:  buttons[len(buttons)-1],
	})
	if err != nil {
		return "", err
	}
	return mapMessageDialogResult(result, buttons), nil
}
