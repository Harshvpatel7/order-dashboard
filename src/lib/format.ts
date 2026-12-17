const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const money = (n: number) => inr.format(n);
export const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
export const num = (n: number) => new Intl.NumberFormat("en-IN").format(n);
export const day = (iso: string) => iso.slice(0, 10);
