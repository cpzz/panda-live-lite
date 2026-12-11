//go:build windows

package backend

import (
	"strings"

	"golang.org/x/sys/windows"
)

// detectSystemLanguage returns the user's preferred UI locale as zh or en.
func detectSystemLanguage() string {
	languages, err := windows.GetUserPreferredUILanguages(windows.MUI_LANGUAGE_NAME)
	if err == nil {
		for _, language := range languages {
			if strings.HasPrefix(strings.ToLower(language), "zh") {
				return "zh"
			}
		}
		if len(languages) > 0 {
			return "en"
		}
	}
	return "en"
}
