import { describe, expect, it } from "vitest";
import { detectLanguage, languageLabel } from "@/lib/languages";

describe("detectLanguage", () => {
  it("maps common extensions", () => {
    expect(detectLanguage("src/App.tsx")).toBe("typescript");
    expect(detectLanguage("src-tauri/src/lib.rs")).toBe("rust");
    expect(detectLanguage("README.md")).toBe("markdown");
    expect(detectLanguage("package.json")).toBe("json");
    expect(detectLanguage("styles/global.css")).toBe("css");
  });

  it("falls back to plain text for unknown files", () => {
    expect(detectLanguage("Dockerfile")).toBe("plaintext");
    expect(detectLanguage(".gitignore")).toBe("plaintext");
    expect(detectLanguage("notes.xyz")).toBe("plaintext");
  });

  it("labels languages for the UI", () => {
    expect(languageLabel("typescript")).toBe("TypeScript");
    expect(languageLabel("rust")).toBe("Rust");
  });
});
