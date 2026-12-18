/** Money helpers. Energy cost numerator = rate in kobo/hour × duration in minutes. */

/** Convert an energy cost numerator to naira (÷ 60 minutes, ÷ 100 kobo). */
export const costNaira = (numerator: number) => numerator / 6000;

/** Format naira with the Nigerian naira symbol. */
export const money = (naira: number) =>
  '₦' + naira.toLocaleString('en-NG', { maximumFractionDigits: 2 });

/** Format an energy cost numerator directly as naira. */
export const formatCost = (numerator: number) => money(costNaira(numerator));
