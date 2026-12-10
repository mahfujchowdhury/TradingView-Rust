import { describe, expect, it } from "vitest";
import { PRODUCT_MENU, TOP_TABS } from "../right-rail-tabs";

describe("the right rail's products menu", () => {
  const ids = new Set(TOP_TABS.map((t) => t.id));

  it("lists buttons that exist, once each", () => {
    const listed = PRODUCT_MENU.flatMap((g) => g.ids);
    expect(listed.filter((id) => !ids.has(id))).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("opens from the products button", () => {
    expect(TOP_TABS.find((t) => t.id === "products-button")?.comingSoon).toBeFalsy();
  });
});
