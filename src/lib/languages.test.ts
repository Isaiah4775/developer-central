import { describe, expect, it } from "vitest";
import { languageExtension } from "@/editor/languageExtensions";
import { LANGUAGES, detectLanguage, languageLabel } from "@/lib/languages";

describe("detectLanguage", () => {
  it("maps common extensions", () => {
    expect(detectLanguage("src/App.tsx")).toBe("typescript");
    expect(detectLanguage("src-tauri/src/lib.rs")).toBe("rust");
    expect(detectLanguage("README.md")).toBe("markdown");
    expect(detectLanguage("package.json")).toBe("json");
    expect(detectLanguage("styles/global.css")).toBe("css");
    expect(detectLanguage("src/main.java")).toBe("java");
    expect(detectLanguage("src/lib.go")).toBe("go");
    expect(detectLanguage("app/models/user.rb")).toBe("ruby");
    expect(detectLanguage("schema.sql")).toBe("sql");
    expect(detectLanguage("query.csv")).toBe("csv");
    expect(detectLanguage("changes.diff")).toBe("diff");
    expect(detectLanguage("CMakeLists.txt")).toBe("cmake");
  });

  it("detects container and build files", () => {
    expect(detectLanguage("Dockerfile")).toBe("dockerfile");
    expect(detectLanguage("Dockerfile.prod")).toBe("dockerfile");
    expect(detectLanguage("Makefile")).toBe("shell");
    expect(detectLanguage("Cargo.toml")).toBe("toml");
  });

  it("detects shebang executables without extensions", () => {
    expect(detectLanguage("scripts/deploy", "#!/bin/bash\necho hi")).toBe("shell");
    expect(detectLanguage("tool", "#!/usr/bin/env python3\nprint(1)")).toBe("python");
    expect(detectLanguage("cli", "#!/usr/bin/env node\nconsole.log(1)")).toBe("javascript");
  });

  it("falls back to plain text for unknown files", () => {
    expect(detectLanguage(".gitignore")).toBe("plaintext");
    expect(detectLanguage("notes.xyz")).toBe("plaintext");
  });

  it("labels languages for the UI", () => {
    expect(languageLabel("typescript")).toBe("TypeScript");
    expect(languageLabel("rust")).toBe("Rust");
    expect(languageLabel("java")).toBe("Java");
    expect(languageLabel("dockerfile")).toBe("Dockerfile");
  });

  it("matches every language's declared grammar to a real extension", () => {
    for (const language of LANGUAGES) {
      const extension = languageExtension(language.id);
      if (language.grammar) expect(extension, language.id).not.toBeNull();
      else expect(extension, language.id).toBeNull();
    }
    expect(languageExtension("unknown-xyz")).toBeNull();
  });
});
