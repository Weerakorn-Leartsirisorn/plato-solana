// Turns parsed token accounts into balances. No network calls live here.

export type Holding = {
  mint: string;
  amount: number;
  decimals: number;
};

export type ParsedTokenAccount = {
  account: {
    data: {
      parsed?: {
        info?: {
          mint?: string;
          tokenAmount?: {
            amount: string;
            decimals: number;
            uiAmount: number | null;
            uiAmountString?: string;
          };
        };
      };
    };
  };
};

// UI amount is the raw token balance divided by 10^decimals.
export function holdingsFromParsedAccounts(accounts: ParsedTokenAccount[]): Holding[] {
  const totals = new Map<string, { raw: bigint; decimals: number }>();

  for (const account of accounts) {
    const info = account.account?.data?.parsed?.info;
    const mint = info?.mint;
    const tokenAmount = info?.tokenAmount;
    if (!mint || !tokenAmount) continue;
    if (!Number.isInteger(tokenAmount.decimals) || tokenAmount.decimals < 0) continue;

    let raw: bigint;
    try {
      raw = BigInt(tokenAmount.amount);
    } catch {
      continue;
    }
    if (raw <= BigInt(0)) continue;

    const existing = totals.get(mint);
    if (existing) {
      existing.raw += raw;
      continue;
    }
    totals.set(mint, { raw, decimals: tokenAmount.decimals });
  }

  const holdings: Holding[] = [];
  for (const [mint, total] of totals) {
    holdings.push({
      mint,
      amount: Number(total.raw) / 10 ** total.decimals,
      decimals: total.decimals,
    });
  }
  return holdings;
}

export function isHolding(value: unknown): value is Holding {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.mint === "string" &&
    typeof row.amount === "number" &&
    Number.isFinite(row.amount) &&
    typeof row.decimals === "number" &&
    Number.isInteger(row.decimals)
  );
}

export function isHoldingList(value: unknown): value is Holding[] {
  return Array.isArray(value) && value.every(isHolding);
}
