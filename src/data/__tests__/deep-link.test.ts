import { describe, expect, it } from "vitest";
import { linkedPost, openedLink, postOfLink } from "../deep-link";

describe("candlecraft:// links", () => {
  it("reads a post's link", () => {
    expect(linkedPost("candlecraft://post/tkjs1al6fa")).toBe("tkjs1al6fa");
    expect(linkedPost("candlecraft://post/TKJS1AL6FA/")).toBe("tkjs1al6fa");
    expect(linkedPost("candlecraft://p/tkjs1al6fa?from=web")).toBe("tkjs1al6fa");
  });
  it("ignores anything else", () => {
    for (const u of ["https://community.candlecraft.markets/p/abc123", "candlecraft://chart?symbol=NVDA", "candlecraft://post/../x", "candlecraft://post/"]) expect(linkedPost(u)).toBeNull();
  });
});

describe("links the main menu opens from the clipboard", () => {
  const site = "https://community.candlecraft.markets";
  it("reads an app link or a post's page", () => {
    expect(postOfLink("candlecraft://post/tkjs1al6fa", site)).toBe("tkjs1al6fa");
    expect(postOfLink(" https://community.candlecraft.markets/p/TKJS1AL6FA/?x=1 ", site)).toBe("tkjs1al6fa");
  });
  it("ignores anything else", () => {
    for (const u of ["", "hello", "https://community.candlecraft.markets/", "https://community.candlecraft.markets/p/", "https://example.com/p/abc123", "https://community.candlecraft.markets/p/abc123/extra"])
      expect(postOfLink(u, site)).toBeNull();
  });
});

describe("links the app opens (#350)", () => {
  it("tells a post from a chart", () => {
    expect(openedLink("candlecraft://post/tkjs1al6fa")).toEqual({ post: "tkjs1al6fa" });
    expect(openedLink("candlecraft://chart?symbol=ARRY&interval=60")).toEqual({ chart: { symbol: "ARRY", interval: "60" } });
    expect(openedLink("https://demo.candlecraft.markets/chart/?symbol=ARRY")).toEqual({ chart: { symbol: "ARRY" } });
    expect(openedLink("hello")).toBeNull();
  });
});
