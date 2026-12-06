//go:build !windows

package backend

import "errors"

// unsupportedRegistryStore keeps the project buildable on non-Windows hosts.
// File association is a Windows-only feature; reads report "not associated"
// and writes return an explicit error.
type unsupportedRegistryStore struct{}

func newRegistryStore() registryStore {
	return unsupportedRegistryStore{}
}

func (unsupportedRegistryStore) stringValue(string, string) (string, bool, error) {
	return "", false, nil
}

func (unsupportedRegistryStore) setStringValue(string, string, string) error {
	return errors.New("file association is only available on Windows")
}

func (unsupportedRegistryStore) deleteValue(string, string) error {
	return errors.New("file association is only available on Windows")
}

func (unsupportedRegistryStore) deleteKey(string) error {
	return errors.New("file association is only available on Windows")
}
