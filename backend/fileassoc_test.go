package backend

import (
	"errors"
	"testing"
)

// fakeRegistryStore is an in-memory registryStore for file association tests.
type fakeRegistryStore struct {
	values map[string]map[string]string
	keys   map[string]bool
	failOn string
}

func newFakeRegistryStore() *fakeRegistryStore {
	return &fakeRegistryStore{
		values: map[string]map[string]string{},
		keys:   map[string]bool{},
	}
}

func (f *fakeRegistryStore) stringValue(key, name string) (string, bool, error) {
	if f.failOn == "read:"+key {
		return "", false, errors.New("read failed")
	}
	values, ok := f.values[key]
	if !ok {
		return "", false, nil
	}
	value, ok := values[name]
	return value, ok, nil
}

func (f *fakeRegistryStore) setStringValue(key, name, value string) error {
	if f.failOn == "write:"+key {
		return errors.New("write failed")
	}
	if f.values[key] == nil {
		f.values[key] = map[string]string{}
	}
	f.values[key][name] = value
	f.keys[key] = true
	return nil
}

func (f *fakeRegistryStore) deleteValue(key, name string) error {
	if f.failOn == "deleteValue:"+key {
		return errors.New("delete value failed")
	}
	delete(f.values[key], name)
	return nil
}

func (f *fakeRegistryStore) deleteKey(key string) error {
	if f.failOn == "deleteKey:"+key {
		return errors.New("delete key failed")
	}
	delete(f.values, key)
	delete(f.keys, key)
	return nil
}

func TestFileAssociationEnabled(t *testing.T) {
	store := newFakeRegistryStore()
	if enabled, err := fileAssociationEnabled(store); err != nil || enabled {
		t.Fatalf("fresh store: enabled=%v err=%v, want false/nil", enabled, err)
	}

	if err := store.setStringValue(fileAssocMdKey, "", fileAssocProgID); err != nil {
		t.Fatal(err)
	}
	if enabled, _ := fileAssociationEnabled(store); enabled {
		t.Error("only .md associated must not count as fully enabled")
	}
	if err := store.setStringValue(fileAssocMarkdownKey, "", "OtherApp.Markdown"); err != nil {
		t.Fatal(err)
	}
	if enabled, _ := fileAssociationEnabled(store); enabled {
		t.Error("different .markdown ProgID must not count as enabled")
	}

	if err := store.setStringValue(fileAssocMarkdownKey, "", fileAssocProgID); err != nil {
		t.Fatal(err)
	}
	if enabled, err := fileAssociationEnabled(store); err != nil || !enabled {
		t.Fatalf("both associated: enabled=%v err=%v, want true/nil", enabled, err)
	}

	store.failOn = "read:" + fileAssocMdKey
	if _, err := fileAssociationEnabled(store); err == nil {
		t.Error("read error must be propagated")
	}
}

func TestEnableAndDisableFileAssociation(t *testing.T) {
	store := newFakeRegistryStore()
	if err := store.setStringValue(fileAssocMdKey, "", "OriginalApp.Md"); err != nil {
		t.Fatal(err)
	}
	// .markdown intentionally has no original default.

	if err := enableFileAssociation(store, `C:\Program Files\Panda Live Lite\panda-live-lite.exe`); err != nil {
		t.Fatalf("enableFileAssociation() error = %v", err)
	}
	if enabled, _ := fileAssociationEnabled(store); !enabled {
		t.Error("association not enabled after enableFileAssociation")
	}
	command, exists, err := store.stringValue(fileAssocCommandKey, "")
	if err != nil || !exists {
		t.Fatalf("command value = %q exists=%v err=%v", command, exists, err)
	}
	want := `"C:\Program Files\Panda Live Lite\panda-live-lite.exe" "%1"`
	if command != want {
		t.Errorf("command = %q, want %q", command, want)
	}

	if err := disableFileAssociation(store); err != nil {
		t.Fatalf("disableFileAssociation() error = %v", err)
	}
	md, exists, _ := store.stringValue(fileAssocMdKey, "")
	if !exists || md != "OriginalApp.Md" {
		t.Errorf("restored .md = %q exists=%v, want OriginalApp.Md", md, exists)
	}
	if _, exists, _ := store.stringValue(fileAssocMarkdownKey, ""); exists {
		t.Error(".markdown default must be absent again after disable")
	}
	for _, key := range []string{fileAssocProgIDKey, fileAssocCommandKey, fileAssocBackupKey} {
		if store.keys[key] {
			t.Errorf("key %q should be removed after disable", key)
		}
	}
}

func TestDisableFileAssociationWithoutBackup(t *testing.T) {
	store := newFakeRegistryStore()
	if err := store.setStringValue(fileAssocMdKey, "", fileAssocProgID); err != nil {
		t.Fatal(err)
	}
	if err := store.setStringValue(fileAssocMarkdownKey, "", "ThirdParty.Markdown"); err != nil {
		t.Fatal(err)
	}

	if err := disableFileAssociation(store); err != nil {
		t.Fatalf("disableFileAssociation() error = %v", err)
	}
	if _, exists, _ := store.stringValue(fileAssocMdKey, ""); exists {
		t.Error("our own .md association should be removed")
	}
	other, exists, _ := store.stringValue(fileAssocMarkdownKey, "")
	if !exists || other != "ThirdParty.Markdown" {
		t.Errorf("unrelated .markdown association changed to %q exists=%v", other, exists)
	}
}

func TestEnableFileAssociationRejectsEmptyPath(t *testing.T) {
	if err := enableFileAssociation(newFakeRegistryStore(), ""); err == nil {
		t.Error("empty executable path must be rejected")
	}
}
