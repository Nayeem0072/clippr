import { describe, it, expect } from "bun:test";
import { languageLabel, privacyLabel, settingsSummary, shouldDetectLanguage } from "./pasteSettings";

describe("languageLabel / privacyLabel", () => {
  it("names languages and privacy levels", () => {
    expect(languageLabel("yaml")).toBe("YAML");
    expect(languageLabel("plaintext")).toBe("Plain Text");
    expect(languageLabel("brainfuck")).toBe("brainfuck");
    expect(privacyLabel("public")).toBe("Public");
    expect(privacyLabel("private")).toBe("Only me");
    expect(privacyLabel("link")).toBe("Secret link");
    expect(privacyLabel("group", "Core team")).toBe("Core team");
    expect(privacyLabel("group")).toBe("Group");
  });
});

describe("settingsSummary", () => {
  it("joins language, privacy and collection for code", () => {
    expect(settingsSummary({ mode: "code", language: "yaml", privacy: "private", showCollection: true })).toBe("YAML · Only me · No collection");
    expect(settingsSummary({ mode: "code", language: "go", privacy: "group", groupName: "Core", showCollection: true, collectionName: "Infra" })).toBe("Go · Core · Infra");
  });

  it("leaves out what doesn't apply", () => {
    expect(settingsSummary({ mode: "markdown", language: "plaintext", privacy: "public", showCollection: true })).toBe("Public · No collection");
    expect(settingsSummary({ mode: "code", language: "sql", privacy: "group", showPrivacy: false })).toBe("SQL");
  });
});

describe("shouldDetectLanguage", () => {
  it("detects on a fresh paste whatever language was preselected", () => {
    expect(shouldDetectLanguage("", "typescript")).toBe(true);
    expect(shouldDetectLanguage("  \n", "python")).toBe(true);
  });
  it("detects into Plain Text, but keeps a language picked for existing text", () => {
    expect(shouldDetectLanguage("hello", "plaintext")).toBe(true);
    expect(shouldDetectLanguage("const a = 1", "typescript")).toBe(false);
  });
});
