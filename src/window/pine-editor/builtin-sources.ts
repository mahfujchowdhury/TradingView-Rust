/*
 * Source code of the built-in indicators. The indicator library ships the
 * source of each standard study (`lightweight-charts-indicators/sources`:
 * plain JavaScript in its library convention, importing `oakscriptjs` and
 * `lightweight-charts-indicators/helpers`). The table is loaded on demand,
 * when a source is first opened.
 *
 * The editor shows a built-in read-only under the script id
 * `builtin:<registry id>` (its own id space next to the stored scripts); a
 * copy of it is a stored script like any other. Built-in sources are
 * JavaScript and the app runs Pine, so the shape says `language: "javascript"`
 * and `runnable: false`: the editor never compiles or runs them as Pine.
 */
import { indicatorName, libraryGroupOf, libraryIds } from "../chart/indicators/registry";
import { typeIdOf } from "../chart/indicators/study-id";
import { isStrategyId } from "../chart/indicators/strategy-entries";
import { USER_INDICATOR_PREFIX } from "../chart/indicators/user-scripts";

export const BUILTIN_SCRIPT_PREFIX = "builtin:";

/** Editor script id of the built-in study type `typeId`. */
export const builtinScriptId = (typeId: string): string => BUILTIN_SCRIPT_PREFIX + typeId;

/** The built-in study type an editor script id shows, else null (a stored script). */
export function builtinTypeOf(scriptId: string): string | null {
  return scriptId.startsWith(BUILTIN_SCRIPT_PREFIX) ? scriptId.slice(BUILTIN_SCRIPT_PREFIX.length) : null;
}

/** Every built-in study's source is JavaScript from the indicator library. The app shows it read-only; the Pine
 *  engine takes Pine source only, so a built-in source is never compiled or run. */
export type BuiltinSourcePolicy = {
  language: "javascript";
  runnable: false;
};

/** The policy every built-in source carries. */
export const BUILTIN_SOURCE_POLICY: BuiltinSourcePolicy = { language: "javascript", runnable: false };

/** A built-in study's source together with the policy that governs its use. */
export type BuiltinSource = BuiltinSourcePolicy & {
  typeId: string;
  name: string;
  source: string;
};

/** The editor's compile guard: a built-in source id is never compiled or run. */
export function isBuiltinSourceId(scriptId: string): boolean {
  return builtinTypeOf(scriptId) !== null;
}

/** Registry ids of the studies with a source in the library: its standard
 *  entries. The app's own built-ins (Volume, the profiles) are not scripts.
 *  (The library's names: the library itself loads on first use.) */
const WITH_SOURCE = new Set(libraryIds("standard"));

/** The built-in study type of a study instance id that has a source, else null. */
export function builtinWithSource(studyId: string): string | null {
  const id = typeIdOf(studyId);
  return WITH_SOURCE.has(id) ? id : null;
}

/** Scripts whose source the app does not ship (the reference app has them as scripts with a source): the
 *  candlestick patterns, the community ports and the strategies other than the user's own. Their "Source code"
 *  menu row is disabled, the state the reference app gives a script whose source cannot be read. */
export function sourceUnavailable(studyId: string): boolean {
  const id = typeIdOf(studyId);
  if (isStrategyId(id)) return !id.slice("strategy:".length).startsWith(USER_INDICATOR_PREFIX);
  const group = libraryGroupOf(id);
  return group === "candlestick" || group === "community";
}

/** Name of a built-in study (its registry name, as the Indicators dialog lists it). */
export function builtinName(typeId: string): string {
  return (WITH_SOURCE.has(typeId) || libraryGroupOf(typeId) ? indicatorName(typeId) : undefined) ?? typeId;
}

/** A built-in row: its study type and name, with the source policy it carries. */
export type BuiltinScriptRow = BuiltinSourcePolicy & { typeId: string; name: string };

/** Every built-in with a source, by name, with its policy (the source stays viewable read-only). */
export function builtinSourceRows(): BuiltinScriptRow[] {
  return [...WITH_SOURCE]
    .map((typeId) => ({ typeId, name: builtinName(typeId), ...BUILTIN_SOURCE_POLICY }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The rows "Create new > Built-in" may offer for a runnable script: none, because every built-in source is
 *  JavaScript and the app runs Pine. The sources remain viewable read-only under "Source code…". */
export function builtinScriptRows(): BuiltinScriptRow[] {
  return builtinSourceRows().filter((row) => row.runnable);
}

let table: Promise<(id: string) => string | undefined> | null = null;

/** Source code of built-in `typeId`, undefined when the library has none. */
export async function loadBuiltinSource(typeId: string): Promise<string | undefined> {
  table ??= import("lightweight-charts-indicators/sources").then((m) => m.builtinSource);
  return (await table)(typeId);
}

/** `typeId`'s source with its policy, for the editor's read-only view. */
export function builtinSourceInfo(typeId: string, source: string): BuiltinSource {
  return { typeId, name: builtinName(typeId), source, ...BUILTIN_SOURCE_POLICY };
}

/** Source and policy of built-in `typeId`, undefined when the library has none. */
export async function loadBuiltinSourceInfo(typeId: string): Promise<BuiltinSource | undefined> {
  const source = await loadBuiltinSource(typeId);
  return source === undefined ? undefined : builtinSourceInfo(typeId, source);
}
