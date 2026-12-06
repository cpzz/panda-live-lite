package backend

import (
	"errors"
	"strings"
)

// fileAssocProgID is the ProgID registered for Markdown files under HKCU.
const fileAssocProgID = "PandaLiveLite.Markdown"

// Registry paths relative to HKEY_CURRENT_USER.
const (
	fileAssocMdKey       = `Software\Classes\.md`
	fileAssocMarkdownKey = `Software\Classes\.markdown`
	fileAssocProgIDKey   = `Software\Classes\PandaLiveLite.Markdown`
	fileAssocCommandKey  = `Software\Classes\PandaLiveLite.Markdown\shell\open\command`
	fileAssocBackupKey   = `Software\Panda Live Lite\FileAssociation`
)

// fileAssocExtensions pairs an extension key with its backup value name.
var fileAssocExtensions = []struct {
	key  string
	name string
}{
	{fileAssocMdKey, "md"},
	{fileAssocMarkdownKey, "markdown"},
}

// registryStore abstracts the registry operations needed by file association,
// so the enable/disable logic can be unit-tested without touching the registry.
type registryStore interface {
	// stringValue returns the value and whether it exists. A missing value is
	// reported as ("", false, nil).
	stringValue(key, name string) (string, bool, error)
	setStringValue(key, name, value string) error
	deleteValue(key, name string) error
	deleteKey(key string) error
}

// fileAssociationEnabled reports whether both Markdown extensions currently
// resolve to this application's ProgID.
func fileAssociationEnabled(store registryStore) (bool, error) {
	for _, ext := range fileAssocExtensions {
		value, exists, err := store.stringValue(ext.key, "")
		if err != nil {
			return false, err
		}
		if !exists || !strings.EqualFold(strings.TrimSpace(value), fileAssocProgID) {
			return false, nil
		}
	}
	return true, nil
}

// enableFileAssociation records the current defaults, registers the ProgID
// and points both Markdown extensions at it.
func enableFileAssociation(store registryStore, exePath string) error {
	if exePath == "" {
		return errors.New("empty executable path")
	}
	if err := backupFileAssociation(store); err != nil {
		return err
	}
	if err := store.setStringValue(fileAssocProgIDKey, "", "Panda Live Lite Markdown Document"); err != nil {
		return err
	}
	command := `"` + exePath + `" "%1"`
	if err := store.setStringValue(fileAssocCommandKey, "", command); err != nil {
		return err
	}
	for _, ext := range fileAssocExtensions {
		if err := store.setStringValue(ext.key, "", fileAssocProgID); err != nil {
			return err
		}
	}
	return nil
}

// backupFileAssociation saves each extension's original default. The presence
// flag distinguishes "no value" from an intentionally empty string.
func backupFileAssociation(store registryStore) error {
	for _, ext := range fileAssocExtensions {
		value, exists, err := store.stringValue(ext.key, "")
		if err != nil {
			return err
		}
		if err := store.setStringValue(fileAssocBackupKey, ext.name, value); err != nil {
			return err
		}
		present := "0"
		if exists {
			present = "1"
		}
		if err := store.setStringValue(fileAssocBackupKey, ext.name+"Present", present); err != nil {
			return err
		}
	}
	return nil
}

// disableFileAssociation restores the original defaults and removes the keys
// created by enableFileAssociation. Without a backup it only removes values
// that still point at our ProgID, never another application's association.
func disableFileAssociation(store registryStore) error {
	for _, ext := range fileAssocExtensions {
		present, backedUp, err := store.stringValue(fileAssocBackupKey, ext.name+"Present")
		if err != nil {
			return err
		}
		if !backedUp || present != "1" {
			value, exists, err := store.stringValue(ext.key, "")
			if err != nil {
				return err
			}
			if exists && strings.EqualFold(strings.TrimSpace(value), fileAssocProgID) {
				if err := store.deleteValue(ext.key, ""); err != nil {
					return err
				}
			}
			continue
		}
		original, _, err := store.stringValue(fileAssocBackupKey, ext.name)
		if err != nil {
			return err
		}
		if original == "" {
			if err := store.deleteValue(ext.key, ""); err != nil {
				return err
			}
		} else if err := store.setStringValue(ext.key, "", original); err != nil {
			return err
		}
	}
	for _, key := range []string{fileAssocCommandKey, fileAssocProgIDKey, fileAssocBackupKey} {
		if err := store.deleteKey(key); err != nil {
			return err
		}
	}
	return nil
}
