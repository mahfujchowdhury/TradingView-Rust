/*
 * Labels of a price line. The previous chart library drew a price line's title
 * in a small plate at the plot's right edge and its value on the price axis,
 * both in the line's label colours. FerroChart draws the value alone in its own
 * colour and the title as plain text over the plot, so the adapter draws the
 * two plates itself. This module only works out their text and colours.
 */

export type PriceLinePlateOptions = {
  price?: number;
  title?: string;
  color?: string;
  axisLabelColor?: string;
  axisLabelTextColor?: string;
};

export type PriceLinePlate = {
  /** The line's title: its own plate over the plot. Empty when it has none. */
  title: string;
  /** The price, as the axis plate shows it. */
  value: string;
  /** Plate background: the label colour, else the line's own colour. */
  back: string;
  /** Text colour the app set, when it set one. */
  textColor?: string;
};

/** The plates of a price line, or null without a finite price. */
export function priceLinePlate(
  options: PriceLinePlateOptions,
  format: (price: number) => string,
): PriceLinePlate | null {
  const price = options.price;
  if (typeof price !== "number" || !Number.isFinite(price)) return null;
  return {
    title: options.title ?? "",
    value: format(price),
    back: options.axisLabelColor || options.color || "#808080",
    textColor: options.axisLabelTextColor,
  };
}
