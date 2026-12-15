// Turns a Jupiter quote into a USDC sale value and an option tag. No network calls.

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const QUOTE_GAP_MS = 1100;
export const MAX_APPRAISED = 15;

// Rows must already be sorted by shadow value, highest first.
export function mintsToAppraise(mintsInShadowOrder: string[]): string[] {
  return mintsInShadowOrder.slice(0, MAX_APPRAISED);
}

export type QuoteRequest = {
  mint: string;
  rawAmount: string;
};

export type SellQuote = {
  mint: string;
  realValue: number | null;
  noRoute: boolean;
};

export type OptionTag = {
  label: string;
  className: "sell" | "parts" | "keep" | "burn";
};

export function realValueFromOutAmount(outAmount: string): number | null {
  if (!/^\d+$/.test(outAmount)) return null;
  return Number(outAmount) / 1_000_000;
}

export function usdcQuote(rawAmount: string): SellQuote {
  return {
    mint: USDC_MINT,
    realValue: realValueFromOutAmount(rawAmount),
    noRoute: false,
  };
}

// "needs-taker" means this response cannot quote without a signing wallet.
export function interpretJupiter(
  mint: string,
  status: number,
  body: unknown,
): SellQuote | "retry" | "needs-taker" {
  if (status === 429) return "retry";
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  if (status === 200 && typeof record.outAmount === "string") {
    const realValue = realValueFromOutAmount(record.outAmount);
    if (realValue !== null) return { mint, realValue, noRoute: false };
  }
  const message = `${record.error ?? ""} ${record.message ?? ""} ${record.errorMessage ?? ""}`.toLowerCase();
  if (message.includes("taker")) return "needs-taker";
  return { mint, realValue: null, noRoute: true };
}

export function illusionPercent(shadow: number | null, real: number | null): number | null {
  if (shadow === null || real === null || shadow <= 0) return null;
  const raw = ((shadow - real) / shadow) * 100;
  return Math.min(100, Math.max(0, raw));
}

const compactUsd = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function signedCompact(sign: string, abs: number): string {
  return `${sign}$${compactUsd.format(abs)}`;
}

function signedCents(sign: string, abs: number): string {
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.01) return "< $0.01";
  const sign = value < 0 ? "-" : "";
  if (abs > 1e15) return `${sign}> $1Q`;
  if (abs >= 1_000_000) return signedCompact(sign, abs);
  return signedCents(sign, abs);
}

// Row amounts switch to compact at $10,000 so $65,366.93 reads $65.4K.
export function formatRowUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.01) return "< $0.01";
  const sign = value < 0 ? "-" : "";
  if (abs > 1e15) return `${sign}> $1Q`;
  if (abs >= 10_000) return signedCompact(sign, abs);
  return signedCents(sign, abs);
}

const compactAmount = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatTokenAmount(amount: number): string {
  if (!Number.isFinite(amount)) return "—";
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 10_000) return `${sign}${compactAmount.format(abs)}`;
  return `${sign}${abs.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function isDustValue(shadow: number | null, real: number | null): boolean {
  return shadow !== null && real !== null && shadow < 0.01 && real < 0.01;
}

export function truthWidth(real: number | null, shadow: number | null): string {
  if (real === null || shadow === null || shadow <= 0) return "0%";
  const pct = Math.min(100, Math.max(0, (real / shadow) * 100));
  return `${pct}%`;
}

export function optionTag(input: {
  known: boolean;
  shadow: number | null;
  real: number | null;
  noRoute: boolean;
}): OptionTag {
  if (input.noRoute || input.real === null || input.real < 0.5) {
    return { label: "Burn (no buyers)", className: "burn" };
  }
  const illusion = illusionPercent(input.shadow, input.real);
  if (illusion === null) return { label: "Burn (no buyers)", className: "burn" };
  if (illusion < 10) return { label: "Sell", className: "sell" };
  if (illusion <= 90) return { label: "Sell in parts", className: "parts" };
  return { label: "Keep / Watch", className: "keep" };
}

export function isSellQuote(value: unknown): value is SellQuote {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  const realOk = row.realValue === null || (typeof row.realValue === "number" && Number.isFinite(row.realValue));
  return typeof row.mint === "string" && realOk && typeof row.noRoute === "boolean";
}

export function isSellQuoteList(value: unknown): value is SellQuote[] {
  return Array.isArray(value) && value.every(isSellQuote);
}
