import { commands } from "../bindings";

/**
 * Connect the saved MT5 accounts after the window starts. The backend also
 * tries at startup; this second pass runs on the app's async runtime where the
 * credential store read is reliable, so Settings and the first chart show the
 * account connected without a manual click.
 */
export async function connectSavedMt5(): Promise<void> {
  if (!("__TAURI_INTERNALS__" in window)) return;
  try {
    const listed = await commands.mt5Accounts();
    if (listed.status !== "ok") return;
    for (const account of listed.data) {
      if (!account.connected) await commands.mt5Connect(account.id);
    }
  } catch {
    /* no MT5 account, or its password is not in the credential store */
  }
}
