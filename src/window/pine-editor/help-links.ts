/*
 * The Pine editor's Release notes and Help ▸ (#325, More menu): Release notes opens PineWASM's releases, with a dot
 * until the notes of the pinned version have been opened; Help groups the editor's own help (the scripting page, the
 * keyboard shortcuts), the language's manual and reference and a feature request. Links open in the browser.
 */
import { createSignal } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
import * as kv from "../../data/kv";

const ENGINE_REPO = "https://github.com/artificial-intelligence-edge/PineWASM";
const PINE_VERSION = "26.1.0";
export const RELEASE_NOTES_URL = `${ENGINE_REPO}/releases`;

export type HelpLink = { label: string; icon: string; url?: string };

/** Help ▸, by section. A link without `url` is the app's Keyboard shortcuts panel. */
export const HELP_SECTIONS: { title: string; items: HelpLink[] }[] = [
  {
    title: "Editor references",
    items: [
      { label: "How to use", icon: "profile-help", url: "https://candlecraft.markets/scripting.html" },
      { label: "Keyboard shortcuts", icon: "profile-keyboard" },
    ],
  },
  {
    title: "Pine references",
    items: [
      { label: "User Manual", icon: "oak-help-manual", url: `${ENGINE_REPO}#readme` },
      { label: "Reference manual", icon: "oak-help-reference", url: `${ENGINE_REPO}/blob/main/docs/pine-v6-coverage.md` },
    ],
  },
  {
    title: "Request a feature",
    items: [
      { label: "GitHub", icon: "signin-github", url: "https://github.com/mahfujchowdhury/TradingView-Rust/issues/new?template=feature_request.yml" },
    ],
  },
];

/** The engine version whose release notes were opened last. */
const SEEN_KEY = "ot:pine-editor:releaseNotesSeen";
const [seen, setSeen] = createSignal(kv.getItem(SEEN_KEY));

/** The release notes of the pinned PineWASM version are not opened yet (the menu's dot). */
export const releaseNotesNew = () => seen() !== PINE_VERSION;

export function releaseNotesOpened(): void {
  kv.setItem(SEEN_KEY, PINE_VERSION);
  setSeen(PINE_VERSION);
}

export function openHelpLink(url: string): void {
  void openUrl(url).catch((e) => console.warn("[pine-editor] link not opened", e));
}
