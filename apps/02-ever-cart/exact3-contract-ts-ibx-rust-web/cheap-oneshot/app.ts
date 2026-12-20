// Pure TypeScript helper module compiled to browser ESM (web) and ibex3 .ibc bytecode (iOS) (LLP 1208).
// Export ONLY functions invoked as resource calls from app.contract.

export function formatPrice(cents: number): string {
  const neg = cents < 0;
  const abs = neg ? -cents : cents;
  const dollars = Math.floor(abs / 100);
  const rem = abs - dollars * 100;
  const remStr = rem < 10 ? "0" + rem.toString() : rem.toString();
  const dStr = dollars.toString();
  let grouped = "";
  let count = 0;
  for (let i = dStr.length - 1; i >= 0; i--) {
    grouped = dStr.charAt(i) + grouped;
    count++;
    if (count === 3 && i !== 0) {
      grouped = "," + grouped;
      count = 0;
    }
  }
  const out = "$" + grouped + "." + remStr;
  return neg ? "-" + out : out;
}

export function discCents(subtotal: number, pct: number): number {
  return Math.round((subtotal * pct) / 100);
}

export function afterDiscCents(subtotal: number, disc: number): number {
  return subtotal - disc;
}

export function taxCents(afterDisc: number, rateBp: number): number {
  return Math.round((afterDisc * rateBp) / 10000);
}

export function grandCents(afterDisc: number, tax: number): number {
  return afterDisc + tax;
}

export function cartQtyLabel(qty: number): string {
  return qty.toString();
}
