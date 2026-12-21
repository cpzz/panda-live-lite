package backend

import "testing"

func TestShikiLanguageForPath(t *testing.T) {
	cases := map[string]string{
		"readme.MD":      "markdown",
		"notes.markdown": "markdown",
		"main.ts":        "typescript",
		"script.py":      "python",
		"data.json":      "json",
		"style.css":      "css",
		"config.yml":     "yaml",
		"shape.svg":      "xml",
		"page.htm":       "html",
		"page.xhtml":     "html",
		"flow.puml":      "text",
		"flow.uml":       "text",
		"flow.plantuml":  "text",
		"model.yang":     "yang",
		"notes.txt":      "text",
	}
	for path, want := range cases {
		if got := shikiLanguageForPath(path); got != want {
			t.Errorf("shikiLanguageForPath(%q) = %q, want %q", path, got, want)
		}
	}
	for _, path := range []string{"payload.exe", "report.pdf", "photo.png", "no-extension"} {
		if shikiLanguageForPath(path) != "" {
			t.Errorf("shikiLanguageForPath(%q) unexpectedly resolved", path)
		}
	}
}

func TestIsEditableTextPath(t *testing.T) {
	for _, path := range []string{"readme.md", "notes", "notes.custom", ".gitignore", "shape.svg", "photo.svg"} {
		if !isEditableTextPath(path) {
			t.Errorf("isEditableTextPath(%q) = false, want true", path)
		}
	}
	for _, path := range []string{"photo.png", "icon.ico", "animation.gif", "report.pdf"} {
		if isEditableTextPath(path) {
			t.Errorf("isEditableTextPath(%q) = true, want false", path)
		}
	}
}
