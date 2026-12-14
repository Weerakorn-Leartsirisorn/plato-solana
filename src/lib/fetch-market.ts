// Loads token prices from CoinGecko in batches of 30.

import {
  batchesOf,
  COINGECKO_BATCH_SIZE,
  quotesFromTokenResponse,
  withSimplePrices,
  type MarketQuote,
} from "./market";

export type TokenBatchClient = {
  getTokenBatch(addresses: string[]): Promise<unknown>;
  getSimplePrices?(addresses: string[]): Promise<unknown>;
};

export async function fetchMarket(mints: string[], client: TokenBatchClient): Promise<MarketQuote[]> {
  const unique = [...new Set(mints.map((mint) => mint.trim()).filter((mint) => mint !== ""))];
  let quotes: MarketQuote[] = [];

  for (const batch of batchesOf(unique, COINGECKO_BATCH_SIZE)) {
    const body = await client.getTokenBatch(batch);
    quotes.push(...quotesFromTokenResponse(batch, body));
  }

  if (!client.getSimplePrices) return quotes;

  const missing = quotes.filter((quote) => quote.priceUsd === null).map((quote) => quote.mint);
  for (const batch of batchesOf(missing, COINGECKO_BATCH_SIZE)) {
    const body = await client.getSimplePrices(batch);
    quotes = withSimplePrices(quotes, body);
  }

  return quotes;
}
