package backend

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuildSearchPattern(t *testing.T) {
	plain, err := buildSearchPattern(WorkspaceSearchRequest{Query: "a.b"})
	if err != nil || plain == nil {
		t.Fatalf("plain pattern = %v, %v", plain, err)
	}
	if plain.MatchString("a.b") != true || plain.MatchString("axb") != false {
		t.Errorf("plain query must be literal: %v", plain)
	}
	insensitive, _ := buildSearchPattern(WorkspaceSearchRequest{Query: "TODO", CaseSensitive: false})
	if !insensitive.MatchString("todo") {
		t.Error("case-insensitive pattern should match lowercase")
	}
	sensitive, _ := buildSearchPattern(WorkspaceSearchRequest{Query: "TODO", CaseSensitive: true})
	if sensitive.MatchString("todo") {
		t.Error("case-sensitive pattern should not match lowercase")
	}
	if _, err := buildSearchPattern(WorkspaceSearchRequest{Query: "[", Regex: true}); err == nil {
		t.Error("invalid regex must return an error")
	}
	if re, _ := buildSearchPattern(WorkspaceSearchRequest{Query: ""}); re != nil {
		t.Error("empty query must produce a nil pattern")
	}
}

func TestAllMatchIndexesWholeWord(t *testing.T) {
	re, _ := buildSearchPattern(WorkspaceSearchRequest{Query: "go"})
	spans := allMatchIndexes(re, "go gogo go-ing go", true)
	if len(spans) != 3 {
		t.Fatalf("whole-word spans = %v, want 3", spans)
	}
	partial := allMatchIndexes(re, "go gogo go-ing go", false)
	if len(partial) != 5 {
		t.Fatalf("partial spans = %v, want 5", partial)
	}
}

func TestSearchWorkspaceNamesAndContent(t *testing.T) {
	root := t.TempDir()
	write := func(name, content string) {
		if err := os.WriteFile(filepath.Join(root, name), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("readme.md", "# Hello\nTODO: first\nnothing\nTODO: second\n")
	write("notes.txt", "a todo here\n")
	write("binary.dat", "TODO\x00binary")
	if err := os.MkdirAll(filepath.Join(root, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	write(filepath.Join(".git", "config"), "TODO hidden\n")
	if err := os.MkdirAll(filepath.Join(root, "node_modules", "pkg"), 0o755); err != nil {
		t.Fatal(err)
	}
	write(filepath.Join("node_modules", "pkg", "index.js"), "TODO generated\n")

	app := &App{}
	result, err := app.SearchWorkspace(
		WorkspaceSearchRequest{Query: "todo", CaseSensitive: false},
		[]string{root},
	)
	if err != nil {
		t.Fatal(err)
	}
	byPath := map[string]WorkspaceSearchHit{}
	for _, hit := range result.Hits {
		byPath[filepath.Base(hit.Path)] = hit
	}
	if _, ok := byPath[".git"]; ok {
		t.Error("hidden directory must be skipped")
	}
	if _, ok := byPath["index.js"]; ok {
		t.Error("generated directory must be skipped")
	}
	if _, ok := byPath["binary.dat"]; ok {
		t.Error("binary file must be skipped")
	}
	readme := byPath["readme.md"]
	if len(readme.Matches) != 2 {
		t.Fatalf("readme matches = %+v, want 2", readme.Matches)
	}
	if readme.Matches[0].Line != 2 || readme.Matches[1].Line != 4 {
		t.Errorf("unexpected match lines: %+v", readme.Matches)
	}
	if readme.Matches[0].Column != 0 || readme.Matches[0].Length != 4 {
		t.Errorf("unexpected match span: %+v", readme.Matches[0])
	}
}

func TestSearchWorkspaceNamesOnly(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "todo-list.md"), []byte("no keyword here\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "other.md"), []byte("todo keyword here\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	app := &App{}
	result, err := app.SearchWorkspace(
		WorkspaceSearchRequest{Query: "todo", NamesOnly: true},
		[]string{root},
	)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Hits) != 1 || !strings.HasSuffix(result.Hits[0].Path, "todo-list.md") {
		t.Fatalf("names-only hits = %+v", result.Hits)
	}
	if !result.Hits[0].NameHit || len(result.Hits[0].Matches) != 0 {
		t.Errorf("name hit should have no content matches: %+v", result.Hits[0])
	}
}

func TestSearchWorkspaceRestrictedRoots(t *testing.T) {
	rootA := t.TempDir()
	rootB := t.TempDir()
	for _, dir := range []string{rootA, rootB} {
		if err := os.WriteFile(filepath.Join(dir, "note.md"), []byte("keyword\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	app := &App{}
	result, err := app.SearchWorkspace(
		WorkspaceSearchRequest{Query: "keyword", Roots: []string{rootA}},
		[]string{rootA, rootB},
	)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Hits) != 1 || !strings.HasPrefix(result.Hits[0].Path, filepath.ToSlash(rootA)) {
		t.Fatalf("restricted hits = %+v", result.Hits)
	}
}
