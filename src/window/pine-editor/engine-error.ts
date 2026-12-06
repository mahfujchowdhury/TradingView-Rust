import type { ScriptBacktestError } from "./engine-types";

/** A script failure with the runtime's detail (line/column, missing symbols, strategy code). */
export class ScriptEngineError extends Error {
  constructor(
    public readonly detail: ScriptBacktestError,
    /** True when the runtime was killed (timeout/crash) rather than the script failing normally. */
    public readonly fatal: boolean = false,
  ) {
    super(detail.message);
  }
}
