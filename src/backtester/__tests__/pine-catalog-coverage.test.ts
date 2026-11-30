/** Every built-in and community strategy key has a converted Pine v6 source, and no Pine source is orphaned. */
import { describe, expect, it } from "vitest";
import { BUILTIN_STRATEGIES } from "../builtins";
import { SCRIPT_STRATEGIES } from "../scripts";
import { PINE_SCRIPTS } from "../pine-scripts";

const pineKeys = new Set(PINE_SCRIPTS.map((script) => script.key));
const catalogKeys = [...BUILTIN_STRATEGIES, ...SCRIPT_STRATEGIES].map((strategy) => strategy.key);

describe("Pine strategy coverage", () => {
  it("covers every catalog strategy key", () => {
    expect(catalogKeys.filter((key) => !pineKeys.has(key))).toEqual([]);
  });

  it("has no orphan Pine source", () => {
    const catalog = new Set(catalogKeys);
    expect(PINE_SCRIPTS.map((script) => script.key).filter((key) => !catalog.has(key))).toEqual([]);
  });
});
