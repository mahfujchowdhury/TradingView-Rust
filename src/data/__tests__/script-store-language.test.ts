import { beforeEach, describe, expect, it, vi } from "vitest";

const kv = vi.hoisted(() => ({ store: new Map<string, string>() }));
vi.mock("../kv", () => ({
  getItem: (k: string) => kv.store.get(k) ?? null,
  setItem: (k: string, v: string) => void kv.store.set(k, v),
  removeItem: (k: string) => void kv.store.delete(k),
  onExternalChangePrefix: () => () => {},
}));

import {
  createScript,
  DEFAULT_PINE_TEMPLATE,
  duplicateScript,
  isLegacyScript,
  isPineScript,
  languageOfFile,
  loadScript,
  normalizeScriptLanguage,
  saveSource,
  scriptLanguage,
} from "../script-store";

beforeEach(() => kv.store.clear());

describe("stored script language", () => {
  it("creates a new blank script as Pine v6 with the Pine template", () => {
    const script = createScript();
    expect(script.language).toBe("pine");
    expect(script.source).toBe(DEFAULT_PINE_TEMPLATE);
    expect(script.source.startsWith("//@version=6\n")).toBe(true);
    expect(script.source).toContain("indicator(");
    expect(script.source).toContain("plot(close)");
    expect(loadScript(script.id)?.language).toBe("pine");
  });

  it("keeps a caller-supplied source as JavaScript unless Pine is asked for", () => {
    const script = createScript("Copied", "// copied javascript");
    expect(script.language).toBe("javascript");
    expect(script.source).toBe("// copied javascript");
    expect(loadScript(script.id)?.source).toBe("// copied javascript");
  });

  it("reads an imported file's language from its extension", () => {
    expect(languageOfFile("strategy.js")).toBe("javascript");
    expect(languageOfFile("strategy.MJS")).toBe("javascript");
    expect(languageOfFile("notes.ts")).toBe("javascript");
    expect(languageOfFile("strategy.pine")).toBe("pine");
    expect(languageOfFile("strategy.txt")).toBe("pine");
  });

  it("normalizes a script stored without a language to JavaScript", () => {
    const legacy = {
      id: "legacy",
      name: "Old script",
      source: "// old javascript",
      createdAt: 1,
      updatedAt: 1,
    };
    kv.store.set("ot:pine-editor:script:legacy", JSON.stringify(legacy));

    const loaded = loadScript("legacy");
    expect(loaded).not.toBeNull();
    expect(loaded!.language).toBeUndefined();
    expect(scriptLanguage(loaded!)).toBe("javascript");
    expect(normalizeScriptLanguage(loaded!.language)).toBe("javascript");
    expect(normalizeScriptLanguage(undefined)).toBe("javascript");
    expect(isLegacyScript(loaded!)).toBe(true);
    expect(isPineScript(loaded!)).toBe(false);
  });

  it("saves a legacy script without inventing a language and without rewriting its source", () => {
    const stored = {
      id: "legacy-edit",
      name: "Old script",
      source: "// original",
      createdAt: 1,
      updatedAt: 1,
    };
    kv.store.set("ot:pine-editor:script:legacy-edit", JSON.stringify(stored));

    const edited = "// edited\n  const same = 1;\n";
    saveSource("legacy-edit", edited);

    const raw = JSON.parse(kv.store.get("ot:pine-editor:script:legacy-edit")!);
    expect(raw.language).toBeUndefined();
    expect(raw.source).toBe(edited);
    const loaded = loadScript("legacy-edit")!;
    expect(loaded.language).toBeUndefined();
    expect(scriptLanguage(loaded)).toBe("javascript");
    expect(loaded.source).toBe(edited);
  });

  it("keeps explicit Pine through a save and reload, source untouched", () => {
    const source = '//@version=6\nindicator("Mine")\nplot(high)\n';
    const script = createScript("Pine script", source, "pine");
    expect(script.language).toBe("pine");

    const edited = '//@version=6\nindicator("Mine")\nplot(low)\n';
    saveSource(script.id, edited);

    const loaded = loadScript(script.id)!;
    expect(loaded.language).toBe("pine");
    expect(loaded.source).toBe(edited);
    expect(isPineScript(loaded)).toBe(true);
    expect(isLegacyScript(loaded)).toBe(false);
    expect(scriptLanguage(loaded)).toBe("pine");
  });

  it("keeps the language when a script is duplicated", () => {
    const script = createScript("Pine script", undefined, "pine");
    const copy = duplicateScript(script.id)!;
    expect(copy.language).toBe("pine");
    expect(copy.source).toBe(DEFAULT_PINE_TEMPLATE);
    expect(loadScript(copy.id)?.language).toBe("pine");
  });
});


