/*
 * Tools of dev builds only (never in a release, the tests or the tool list exported for training).
 */
import { AgentError, type AgentTool } from "./mcp";

export const DEV_TOOLS = import.meta.env.DEV && import.meta.env.MODE !== "test";

export function createDevTools(): AgentTool[] {
  return [];
}
