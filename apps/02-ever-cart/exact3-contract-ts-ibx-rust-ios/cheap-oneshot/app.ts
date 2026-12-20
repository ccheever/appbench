// Pure TypeScript helper module compiled to browser ESM (web) and ibex3 .ibc bytecode (iOS) (LLP 1208).
// Export ONLY functions invoked as `resource` calls from app.contract (unused exports are refused by exact-ts-build).

type CartTotals = {
  discountCents: number;
  taxCents: number;
  totalCents: number;
  totalLabel: string;
  subtotalLabel: string;
  discountLabel: string;
  taxLabel: string;
};

function money(cents: number): string {
  const n = cents / 100;
  const s = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `$${s}`;
}

export function cartTotals(subtotalCents: number, discountPct: number, promoApplied: boolean, taxRate: number): CartTotals {
  const sub = subtotalCents > 0 ? subtotalCents : 0;
  const pct = discountPct > 0 ? discountPct : 0;
  const rate = taxRate > 0 ? taxRate : 0;
  const discount = promoApplied ? Math.round((sub * pct) / 100) : 0;
  const taxable = sub - discount;
  const safeTaxable = taxable > 0 ? taxable : 0;
  const tax = Math.round(safeTaxable * rate);
  const total = safeTaxable + tax;
  return {
    discountCents: discount,
    taxCents: tax,
    totalCents: total,
    totalLabel: money(total),
    subtotalLabel: money(sub),
    discountLabel: money(discount),
    taxLabel: money(tax)
  };
}
