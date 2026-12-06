//go:build windows

package backend

import "golang.org/x/sys/windows/registry"

// windowsRegistryStore implements registryStore with HKCU registry access.
type windowsRegistryStore struct{}

func newRegistryStore() registryStore {
	return windowsRegistryStore{}
}

func (windowsRegistryStore) stringValue(key, name string) (string, bool, error) {
	handle, err := registry.OpenKey(registry.CURRENT_USER, key, registry.QUERY_VALUE)
	if err == registry.ErrNotExist {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	defer handle.Close()
	value, _, err := handle.GetStringValue(name)
	if err == registry.ErrNotExist {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return value, true, nil
}

func (windowsRegistryStore) setStringValue(key, name, value string) error {
	handle, _, err := registry.CreateKey(registry.CURRENT_USER, key, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer handle.Close()
	return handle.SetStringValue(name, value)
}

func (windowsRegistryStore) deleteValue(key, name string) error {
	handle, err := registry.OpenKey(registry.CURRENT_USER, key, registry.SET_VALUE)
	if err == registry.ErrNotExist {
		return nil
	}
	if err != nil {
		return err
	}
	defer handle.Close()
	if err := handle.DeleteValue(name); err != nil && err != registry.ErrNotExist {
		return err
	}
	return nil
}

func (windowsRegistryStore) deleteKey(key string) error {
	if err := registry.DeleteKey(registry.CURRENT_USER, key); err != nil && err != registry.ErrNotExist {
		return err
	}
	return nil
}
