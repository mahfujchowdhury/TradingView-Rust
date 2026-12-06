/*
 * Settings > MetaTrader 5: native broker connections.
 *
 * Each account logs in directly to the broker's MT5 access servers
 * (candlecraft-mt5), so there is no MetaTrader terminal and no EA. The
 * password goes to the OS credential store; only the account metadata is
 * kept by the backend.
 */
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { listen } from "@tauri-apps/api/event";
import type { Mt5AccountView } from "../../../bindings";
import { commands } from "../../../bindings";
import { translatePlural } from "../../../i18n/translator";
import { Section } from "./parts";

type CommandResult<T> = { status: "ok"; data: T } | { status: "error"; error: string };

/** The generated commands wrap a Rust `Result` instead of rejecting. */
async function call<T>(pending: Promise<CommandResult<T>>): Promise<T> {
  const result = await pending;
  if (result.status === "error") throw new Error(result.error);
  return result.data;
}

export function Mt5Tab() {
  const [accounts, setAccounts] = createSignal<Mt5AccountView[]>([]);
  const [server, setServer] = createSignal("");
  const [login, setLogin] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [label, setLabel] = createSignal("");
  const [busy, setBusy] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [showPassword, setShowPassword] = createSignal(false);

  const refresh = async () => {
    try {
      setAccounts(await call(commands.mt5Accounts()));
    } catch (e) {
      setError(String(e));
    }
  };
  onMount(() => {
    void refresh();
    let off: (() => void) | undefined;
    void listen("mt5-accounts-changed", () => void refresh()).then((unlisten) => (off = unlisten));
    onCleanup(() => off?.());
  });

  const run = async (what: string, action: () => Promise<CommandResult<unknown>>) => {
    setBusy(what);
    setError(null);
    try {
      await call(action());
      await refresh();
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    const ok = await run("add", () =>
      commands.mt5AddAccount(server().trim(), login().trim(), password(), label().trim() || null),
    );
    if (ok) {
      setServer("");
      setLogin("");
      setPassword("");
      setLabel("");
    }
  };

  return (
    <div class="app-settings-network app-settings-mt5">
      <Section label="METATRADER 5">
        <div class="app-settings-note app-settings-local-note">
          Connect directly to a broker's MetaTrader 5 server. No MetaTrader terminal and no Expert Advisor run: ask/bid, bars and symbols come
          from the broker's own access servers.
        </div>
        <div class="app-settings-note app-settings-local-note">
          The password is kept in the operating system's credential store and never in the app's settings file.
        </div>
      </Section>

      <Section label="ADD AN ACCOUNT">
        <label class="app-settings-field">
          <span class="app-settings-field-label">Server*</span>
          <input
            class="app-settings-input"
            type="text"
            placeholder="Broker server"
            autocomplete="off"
            value={server()}
            onInput={(e) => setServer(e.currentTarget.value)}
          />
        </label>
        <label class="app-settings-field">
          <span class="app-settings-field-label">Account number*</span>
          <input
            class="app-settings-input"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            value={login()}
            onInput={(e) => {
              e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "");
              setLogin(e.currentTarget.value);
            }}
          />
        </label>
        <label class="app-settings-field">
          <span class="app-settings-field-label">Password*</span>
          <span class="app-settings-password">
            <input
              class="app-settings-input"
              type={showPassword() ? "text" : "password"}
              autocomplete="off"
              value={password()}
              onInput={(e) => setPassword(e.currentTarget.value)}
            />
            <button
              type="button"
              class="app-settings-eye"
              aria-label={showPassword() ? "Hide password" : "Show password"}
              onClick={(e) => {
                e.preventDefault();
                setShowPassword(!showPassword());
              }}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
                <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
                <circle cx="12" cy="12" r="3" />
                <Show when={showPassword()}><path d="M4 20 20 4" /></Show>
              </svg>
            </button>
          </span>
        </label>
        <label class="app-settings-field">
          <span class="app-settings-field-label">Label (optional)</span>
          <input class="app-settings-input" type="text" autocomplete="off" value={label()} onInput={(e) => setLabel(e.currentTarget.value)} />
        </label>
        <div class="app-settings-local-add">
          <button
            type="button"
            class="app-settings-btn"
            data-name="mt5-add-account"
            disabled={busy() !== null || !server().trim() || !login().trim() || !password()}
            onClick={() => void add()}
          >
            {busy() === "add" ? "Connecting…" : "Add and connect"}
          </button>
        </div>
        <Show when={error()}>
          <div class="app-settings-field-error">{error()}</div>
        </Show>
      </Section>

      <Section label="ACCOUNTS">
        <For
          each={accounts()}
          fallback={<div class="app-settings-note app-settings-local-note">No MetaTrader 5 account added.</div>}
        >
          {(account) => (
            <section class="app-settings-local-folder" data-name="mt5-account">
              <div class="app-settings-local-head">
                <span class="app-settings-local-path" data-no-translate>
                  {account.broker} · {account.login}
                </span>
                <span class="app-settings-local-status">
                  <span>{account.demo ? "Demo" : "Live"}</span> · <span>{account.connected ? "Connected" : "Not connected"}</span> ·{" "}
                  <span>{translatePlural(account.symbols, { one: "{0} symbol", other: "{0} symbols" })}</span>
                </span>
              </div>
              <div class="app-settings-local-status" data-no-translate>
                {account.server} · {account.exchange}
              </div>
              <div class="app-settings-local-add">
                <Show
                  when={account.connected}
                  fallback={
                    <button
                      type="button"
                      class="app-settings-btn"
                      disabled={busy() !== null}
                      onClick={() => void run(`connect:${account.id}`, () => commands.mt5Connect(account.id))}
                    >
                      {busy() === `connect:${account.id}` ? "Connecting…" : "Connect"}
                    </button>
                  }
                >
                  <button
                    type="button"
                    class="app-settings-btn"
                    disabled={busy() !== null}
                    onClick={() => void run(`disconnect:${account.id}`, () => commands.mt5Disconnect(account.id))}
                  >
                    Disconnect
                  </button>
                </Show>
                <button
                  type="button"
                  class="app-settings-btn"
                  disabled={busy() !== null}
                  onClick={() => void run(`remove:${account.id}`, () => commands.mt5RemoveAccount(account.id))}
                >
                  Remove
                </button>
              </div>
            </section>
          )}
        </For>
      </Section>
    </div>
  );
}
