import { describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("../kv", () => ({
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  onExternalChange: () => () => {},
}));

import { PINE_EDITOR_DEFAULT_WIDTH, PINE_EDITOR_MIN_WIDTH, pineEditorPanel } from "../pine-editor-store";

describe("Pine editor panel state", () => {
  it("opens on the right by default, keeps bottom placement, and clamps its width", () => {
    store.clear();
    expect(pineEditorPanel.open()).toBe(false);
    expect(pineEditorPanel.placement()).toBe("right");
    expect(pineEditorPanel.width()).toBe(PINE_EDITOR_DEFAULT_WIDTH);

    pineEditorPanel.setOpen(true);
    expect(pineEditorPanel.open()).toBe(true);
    expect(store.get("ot:pine-editor:panelOpen")).toBe("1");

    pineEditorPanel.setWidth(100);
    expect(pineEditorPanel.width()).toBe(PINE_EDITOR_MIN_WIDTH);

    pineEditorPanel.setPlacement("bottom");
    expect(pineEditorPanel.placement()).toBe("bottom");
    expect(pineEditorPanel.fullscreen()).toBe(false);
    expect(store.get("ot:pine-editor:placement")).toBe("bottom");

    pineEditorPanel.setFullscreen(true);
    pineEditorPanel.collapse();
    expect(pineEditorPanel.open()).toBe(false);
    expect(pineEditorPanel.fullscreen()).toBe(false);
    expect(pineEditorPanel.collapsed()).toBe(true);

    pineEditorPanel.setOpen(true);
    expect(pineEditorPanel.collapsed()).toBe(false);
  });
});
