import { describe, expect, it } from "vitest";
import type { PluginScripts } from "../../bindings";
import { changedScripts, pluginScriptLanguage, scriptsById, unsupportedScriptLanguage } from "../plugin-scripts";

const set = (scripts: unknown[]): PluginScripts[] => [{ plugin: "algo", pluginName: "OpenAlgo", scripts } as unknown as PluginScripts];

describe("plugin script languages", () => {
  it("accepts and stores a Pine script with its id, name and source unchanged", () => {
    const source = '//@version=6\nindicator("EMA")\nplot(ta.ema(close, 20))\n';
    const byId = scriptsById(set([{ id: "ema", name: "EMA", kind: "indicator", lang: "pine", source }]));
    const item = byId.get("plugin:algo:ema");
    expect(item).toMatchObject({
      id: "plugin:algo:ema",
      name: "EMA",
      source,
      language: "pine",
      kind: "indicator",
      plugin: "algo",
      pluginName: "OpenAlgo",
    });
    expect(item?.source).toBe(source);
  });

  it("defaults a script without a language to legacy JavaScript", () => {
    const byId = scriptsById(set([{ id: "old", name: "Old", kind: null, source: 'indicator("Old")' }]));
    expect(byId.get("plugin:algo:old")?.language).toBe("javascript");
    expect(pluginScriptLanguage(undefined)).toBe("javascript");
    expect(pluginScriptLanguage(null)).toBe("javascript");
  });

  it("reads the language under either name, lang first", () => {
    const byId = scriptsById(
      set([
        { id: "one", name: "One", kind: null, language: "pine", source: "//@version=6\nplot(close)\n" },
        { id: "two", name: "Two", kind: null, lang: "pine", language: "javascript", source: "//@version=6\nplot(open)\n" },
      ]),
    );
    expect(byId.get("plugin:algo:one")?.language).toBe("pine");
    expect(byId.get("plugin:algo:two")?.language).toBe("pine");
  });

  it("rejects an unknown language, storing nothing of that script but the rest of the set", () => {
    const byId = scriptsById(
      set([
        { id: "ok", name: "Ok", kind: null, lang: "pine", source: "//@version=6\nplot(close)\n" },
        { id: "bad", name: "Bad", kind: null, lang: "coffee", source: "whatever" },
        { id: "bad-kind", name: "Bad kind", kind: null, lang: 3, source: "whatever" } as unknown as { id: string; name: string; kind: string; lang: string; source: string },
      ]),
    );
    expect(byId.has("plugin:algo:bad")).toBe(false);
    expect(byId.has("plugin:algo:bad-kind")).toBe(false);
    expect(byId.get("plugin:algo:ok")?.language).toBe("pine");
    expect(pluginScriptLanguage("coffee")).toBeUndefined();
    expect(unsupportedScriptLanguage("coffee")).toBe('Unsupported script language "coffee": use "pine" or "javascript".');
    expect(unsupportedScriptLanguage(3)).toContain("Unsupported script language 3");
  });

  it("keeps the existing kind, id and change handling of a JavaScript script", () => {
    const byId = scriptsById(
      set([
        { id: "flow", name: "Flow", kind: null, source: 'indicator("F")\nstrategy("F")' },
        { id: "plain", name: "Plain", kind: null, source: 'indicator("P")' },
      ]),
    );
    expect(byId.get("plugin:algo:flow")?.kind).toBe("strategy");
    expect(byId.get("plugin:algo:plain")?.kind).toBe("indicator");
    expect([...byId.keys()]).toEqual(["plugin:algo:flow", "plugin:algo:plain"]);

    const before = scriptsById(set([{ id: "s", name: "S", kind: "indicator", source: "plot(close)" }]));
    const after = scriptsById(set([{ id: "s", name: "S", kind: "indicator", lang: "pine", source: "plot(close)" }]));
    expect([...changedScripts(before, after)]).toEqual(["plugin:algo:s"]);
    expect(changedScripts(after, after).size).toBe(0);
  });
});
