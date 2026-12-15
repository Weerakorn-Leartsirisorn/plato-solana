// CoinGecko onchain token rows, plus shadow value. No network calls live here.

import type { Holding } from "./holdings";

// Demo plan: https://docs.coingecko.com/reference/tokens-data-contract-addresses
export const COINGECKO_BATCH_SIZE = 30;

export const COINGECKO_MULTI_TOKEN_PATH = "/onchain/networks/solana/tokens/multi";

export type MarketQuote = {
  mint: string;
  known: boolean;
  name: string | null;
  symbol: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  change24h: number | null;
};

export type TokenRow = {
  mint: string;
  amount: number;
  known: boolean;
  name: string | null;
  symbol: string | null;
  priceUsd: number | null;
  shadowValue: number | null;
  liquidityUsd: number | null;
  change24h: number | null;
  phantom: boolean;
};

export function tokenBatchUrl(addresses: string[]): string {
  const joined = addresses.join(",");
  return `https://api.coingecko.com/api/v3${COINGECKO_MULTI_TOKEN_PATH}/${joined}?include=top_pools`;
}

export function simplePriceUrl(addresses: string[]): string {
  const joined = addresses.join(",");
  return `https://api.coingecko.com/api/v3/onchain/simple/networks/solana/token_price/${joined}?include_24hr_price_change=true&include_inactive_source=true`;
}

export function batchesOf<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function unknownQuote(mint: string): MarketQuote {
  return {
    mint,
    known: false,
    name: null,
    symbol: null,
    priceUsd: null,
    liquidityUsd: null,
    change24h: null,
  };
}

type PoolRecord = {
  id?: unknown;
  type?: unknown;
  attributes?: {
    base_token_price_usd?: unknown;
    quote_token_price_usd?: unknown;
    price_change_percentage?: { h24?: unknown };
  };
  relationships?: {
    base_token?: { data?: { id?: unknown } };
    quote_token?: { data?: { id?: unknown } };
  };
};

function addressFromTokenId(id: unknown): string | null {
  if (typeof id !== "string") return null;
  const prefix = "solana_";
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}

// The top pool price that belongs to this mint. USDC is often the quote token, not the base.
function priceFromPool(pool: PoolRecord, mint: string): number | null {
  const base = addressFromTokenId(pool.relationships?.base_token?.data?.id);
  const quote = addressFromTokenId(pool.relationships?.quote_token?.data?.id);
  if (base === mint) return finiteNumber(pool.attributes?.base_token_price_usd);
  if (quote === mint) return finiteNumber(pool.attributes?.quote_token_price_usd);
  return null;
}

// One quote per requested mint. CoinGecko omits addresses it does not know.
export function quotesFromTokenResponse(requestedMints: string[], body: unknown): MarketQuote[] {
  const poolsById = new Map<string, PoolRecord>();
  const quoteByMint = new Map<string, MarketQuote>();

  if (typeof body === "object" && body !== null) {
    const record = body as { data?: unknown; included?: unknown };
    if (Array.isArray(record.included)) {
      for (const item of record.included) {
        if (typeof item !== "object" || item === null) continue;
        const pool = item as PoolRecord;
        if (pool.type !== "pool" || typeof pool.id !== "string") continue;
        poolsById.set(pool.id, pool);
      }
    }

    if (Array.isArray(record.data)) {
      for (const item of record.data) {
        if (typeof item !== "object" || item === null) continue;
        const token = item as {
          attributes?: {
            address?: unknown;
            name?: unknown;
            symbol?: unknown;
            price_usd?: unknown;
            total_reserve_in_usd?: unknown;
          };
          relationships?: { top_pools?: { data?: { id?: unknown }[] } };
        };
        const mint = token.attributes?.address;
        if (typeof mint !== "string" || mint === "") continue;
        const poolId = token.relationships?.top_pools?.data?.[0]?.id;
        const pool = typeof poolId === "string" ? poolsById.get(poolId) : undefined;
        let priceUsd = finiteNumber(token.attributes?.price_usd);
        if (priceUsd === null && pool) priceUsd = priceFromPool(pool, mint);
        quoteByMint.set(mint, {
          mint,
          known: true,
          name: text(token.attributes?.name),
          symbol: text(token.attributes?.symbol),
          priceUsd,
          liquidityUsd: finiteNumber(token.attributes?.total_reserve_in_usd),
          change24h: pool ? finiteNumber(pool.attributes?.price_change_percentage?.h24) : null,
        });
      }
    }
  }

  return requestedMints.map((mint) => quoteByMint.get(mint) ?? unknownQuote(mint));
}

export function withSimplePrices(quotes: MarketQuote[], body: unknown): MarketQuote[] {
  const attributes =
    typeof body === "object" && body !== null
      ? (body as { data?: { attributes?: { token_prices?: unknown; h24_price_change_percentage?: unknown } } })
          .data?.attributes
      : undefined;
  const prices = attributes?.token_prices;
  const changes = attributes?.h24_price_change_percentage;
  if (typeof prices !== "object" || prices === null) return quotes;

  return quotes.map((quote) => {
    if (!(quote.mint in prices)) return quote;
    const priceUsd = finiteNumber((prices as Record<string, unknown>)[quote.mint]);
    const change24h =
      typeof changes === "object" && changes !== null
        ? finiteNumber((changes as Record<string, unknown>)[quote.mint])
        : null;
    return {
      ...quote,
      priceUsd: quote.priceUsd ?? priceUsd,
      change24h: quote.change24h ?? change24h,
    };
  });
}

// A listed value is phantom when the pool holds less than a tenth of it.
export function isPhantomPrice(shadowValue: number | null, liquidityUsd: number | null): boolean {
  if (shadowValue === null || !Number.isFinite(shadowValue)) return false;
  if (liquidityUsd === null || !Number.isFinite(liquidityUsd)) return shadowValue > 1_000_000;
  return shadowValue > 10 * liquidityUsd;
}

function rowRank(row: TokenRow): number {
  if (row.shadowValue === null) return 2;
  if (row.phantom) return 1;
  return 0;
}

export function tokenRows(holdings: Holding[], quotes: MarketQuote[]): TokenRow[] {
  const quoteByMint = new Map(quotes.map((quote) => [quote.mint, quote]));
  const rows = holdings.map((holding) => {
    const quote = quoteByMint.get(holding.mint);
    const priceUsd = quote?.priceUsd ?? null;
    const shadowValue = priceUsd === null ? null : holding.amount * priceUsd;
    const liquidityUsd = quote?.liquidityUsd ?? null;
    return {
      mint: holding.mint,
      amount: holding.amount,
      known: quote?.known ?? false,
      name: quote?.name ?? null,
      symbol: quote?.symbol ?? null,
      priceUsd,
      shadowValue,
      liquidityUsd,
      change24h: quote?.change24h ?? null,
      phantom: isPhantomPrice(shadowValue, liquidityUsd),
    };
  });

  rows.sort((left, right) => {
    const rank = rowRank(left) - rowRank(right);
    if (rank !== 0) return rank;
    if (left.shadowValue === null || right.shadowValue === null) return left.mint.localeCompare(right.mint);
    if (left.shadowValue !== right.shadowValue) return right.shadowValue - left.shadowValue;
    return left.mint.localeCompare(right.mint);
  });

  return rows;
}

export function isMarketQuote(value: unknown): value is MarketQuote {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  const optionalNumber = (field: unknown) => field === null || (typeof field === "number" && Number.isFinite(field));
  const optionalText = (field: unknown) => field === null || typeof field === "string";
  return (
    typeof row.mint === "string" &&
    typeof row.known === "boolean" &&
    optionalText(row.name) &&
    optionalText(row.symbol) &&
    optionalNumber(row.priceUsd) &&
    optionalNumber(row.liquidityUsd) &&
    optionalNumber(row.change24h)
  );
}

export function isMarketQuoteList(value: unknown): value is MarketQuote[] {
  return Array.isArray(value) && value.every(isMarketQuote);
}
