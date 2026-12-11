//go:build !windows

package backend

import (
	"os"
	"strings"
)

// detectSystemLanguage returns the process locale as zh or en.
func detectSystemLanguage() string {
	for _, key := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		value := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
		if value == "" || value == "c" || value == "posix" {
			continue
		}
		if strings.HasPrefix(value, "zh") {
			return "zh"
		}
		return "en"
	}
	return "en"
}
