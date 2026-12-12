import { describe, expect, it } from "vitest";
import { priceLinePlate } from "../price-line-label";

const price = (p: number) => p.toFixed(2);

describe("price line plates", () => {
  it("keeps the title over the plot and the value on the axis", () => {
    expect(priceLinePlate({ price: 359.5, title: "High" }, price)).toEqual({
      title: "High",
      value: "359.50",
      back: "#808080",
      textColor: undefined,
    });
  });

  it("takes the label colours, then the line colour for the plates", () => {
    expect(priceLinePlate({ price: 1, axisLabelColor: "#142e61", axisLabelTextColor: "#fff" }, price)).toEqual({
      title: "",
      value: "1.00",
      back: "#142e61",
      textColor: "#fff",
    });
    expect(priceLinePlate({ price: 1, color: "#2962ff" }, price)?.back).toBe("#2962ff");
  });

  it("has no plates without a price", () => {
    expect(priceLinePlate({ price: Number.NaN }, price)).toBeNull();
    expect(priceLinePlate({}, price)).toBeNull();
  });
});
