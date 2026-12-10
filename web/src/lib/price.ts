export interface Prices {
  bwSingleP: number;
  bwDoubleP: number;
  colorSingleP: number;
  colorDoubleP: number;
}

export function rateFor(prices: Prices, color: boolean, duplex: boolean): number {
  if (color) return duplex ? prices.colorDoubleP : prices.colorSingleP;
  return duplex ? prices.bwDoubleP : prices.bwSingleP;
}

/** priceP = copies * sum(selectedPages) * rate (integer paise). */
export function computePrice(
  prices: Prices,
  opts: { copies: number; color: boolean; duplex: boolean; selectedPages: number[] },
): number {
  const sum = opts.selectedPages.reduce((a, b) => a + b, 0);
  return opts.copies * sum * rateFor(prices, opts.color, opts.duplex);
}

export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  return `₹${Number.isInteger(rupees) ? rupees : rupees.toFixed(2)}`;
}
