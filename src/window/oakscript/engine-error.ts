import type { OakBacktestError } from "./engine-types";

/** A script failure with the runtime's detail (line/column, missing symbols, strategy code). */
export class OakEngineError extends Error {
  constructor(
    public readonly detail: OakBacktestError,
    /** True when the runtime was killed (timeout/crash) rather than the script failing normally. */
    public readonly fatal: boolean = false,
  ) {
    super(detail.message);
  }
}
