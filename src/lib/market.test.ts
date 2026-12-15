import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fetchMarket, type TokenBatchClient } from "./fetch-market";
import type { Holding } from "./holdings";
import {
  COINGECKO_BATCH_SIZE,
  quotesFromTokenResponse,
  tokenBatchUrl,
  isPhantomPrice,
  tokenRows,
  withSimplePrices,
} from "./market";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const UNKNOWN = "11111111111111111111111111111111";

function holding(mint: string, amount: number): Holding {
  return { mint, amount, decimals: 6, rawAmount: "1" };
}

describe("quotesFromTokenResponse", () => {
  it("reads name, symbol, price, reserve, and the top pool 24h change", () => {
    const quotes = quotesFromTokenResponse([USDC], {
      data: [
        {
          type: "token",
          attributes: {
            address: USDC,
            name: "USD Coin",
            symbol: "USDC",
            price_usd: "0.999",
            total_reserve_in_usd: "2500000.5",
          },
          relationships: { top_pools: { data: [{ id: "pool-usdc", type: "pool" }] } },
        },
      ],
      included: [
        {
          id: "pool-usdc",
          type: "pool",
          attributes: { price_change_percentage: { h24: "-0.12" } },
        },
      ],
    });

    assert.deepEqual(quotes, [
      {
        mint: USDC,
        known: true,
        name: "USD Coin",
        symbol: "USDC",
        priceUsd: 0.999,
        liquidityUsd: 2500000.5,
        change24h: -0.12,
      },
    ]);
  });

  it("uses the top pool side that matches the mint when price_usd is null", () => {
    const quotes = quotesFromTokenResponse([USDC], {
      data: [
        {
          type: "token",
          attributes: {
            address: USDC,
            name: "USD Coin",
            symbol: "USDC",
            price_usd: null,
            total_reserve_in_usd: "2500000",
          },
          relationships: { top_pools: { data: [{ id: "pool-usdc", type: "pool" }] } },
        },
      ],
      included: [
        {
          id: "pool-usdc",
          type: "pool",
          attributes: {
            base_token_price_usd: "0.12",
            quote_token_price_usd: "1.001",
            price_change_percentage: { h24: "0.2" },
          },
          relationships: {
            base_token: { data: { id: "solana_SomeOtherMint" } },
            quote_token: { data: { id: `solana_${USDC}` } },
          },
        },
      ],
    });

    assert.equal(quotes[0]?.priceUsd, 1.001);
    assert.equal(quotes[0]?.change24h, 0.2);
  });

  it("keeps mints CoinGecko does not return", () => {
    const quotes = quotesFromTokenResponse([USDC, UNKNOWN], {
      data: [
        {
          type: "token",
          attributes: {
            address: USDC,
            name: "USD Coin",
            symbol: "USDC",
            price_usd: "1",
            total_reserve_in_usd: "10",
          },
        },
      ],
    });

    assert.equal(quotes[1]?.known, false);
    assert.equal(quotes[1]?.mint, UNKNOWN);
    assert.equal(quotes[1]?.name, null);
    assert.equal(quotes[1]?.priceUsd, null);
  });
});

describe("isPhantomPrice", () => {
  it("flags a listed value more than ten times the pool, or a huge value with no pool", () => {
    assert.equal(isPhantomPrice(100, 9), true);
    assert.equal(isPhantomPrice(100, 10), false);
    assert.equal(isPhantomPrice(1_000_000, null), false);
    assert.equal(isPhantomPrice(1_000_001, null), true);
    assert.equal(isPhantomPrice(null, null), false);
    assert.equal(isPhantomPrice(50, null), false);
  });
});

describe("tokenRows", () => {
  it("sets shadow value to amount times price and sorts highest first", () => {
    const rows = tokenRows(
      [holding("low", 10), holding("high", 2), holding("none", 50)],
      [
        {
          mint: "low",
          known: true,
          name: "Low",
          symbol: "LOW",
          priceUsd: 1,
          liquidityUsd: 5,
          change24h: 1,
        },
        {
          mint: "high",
          known: true,
          name: "High",
          symbol: "HIGH",
          priceUsd: 8,
          liquidityUsd: 9,
          change24h: -2,
        },
        {
          mint: "none",
          known: false,
          name: null,
          symbol: null,
          priceUsd: null,
          liquidityUsd: null,
          change24h: null,
        },
      ],
    );

    assert.deepEqual(
      rows.map((row) => [row.mint, row.shadowValue]),
      [
        ["high", 16],
        ["low", 10],
        ["none", null],
      ],
    );
    assert.equal(rows.every((row) => row.phantom === false), true);
  });

  it("lists real prices, then phantom prices, then unidentified tokens", () => {
    const rows = tokenRows(
      [holding("ghost", 1), holding("real", 4), holding("none", 9), holding("pool", 2)],
      [
        {
          mint: "ghost",
          known: true,
          name: "Ghost",
          symbol: "GHOST",
          priceUsd: 2_000_000,
          liquidityUsd: null,
          change24h: null,
        },
        {
          mint: "real",
          known: true,
          name: "Real",
          symbol: "REAL",
          priceUsd: 3,
          liquidityUsd: 100,
          change24h: null,
        },
        {
          mint: "none",
          known: false,
          name: null,
          symbol: null,
          priceUsd: null,
          liquidityUsd: null,
          change24h: null,
        },
        {
          mint: "pool",
          known: true,
          name: "Pool",
          symbol: "POOL",
          priceUsd: 40,
          liquidityUsd: 1,
          change24h: null,
        },
      ],
    );

    assert.deepEqual(
      rows.map((row) => [row.mint, row.phantom, row.shadowValue]),
      [
        ["real", false, 12],
        ["ghost", true, 2_000_000],
        ["pool", true, 80],
        ["none", false, null],
      ],
    );
  });
});

describe("withSimplePrices", () => {
  it("fills a missing price and 24h change without replacing a price we already have", () => {
    const quotes = withSimplePrices(
      [
        {
          mint: "HasPrice",
          known: true,
          name: "Has",
          symbol: "HAS",
          priceUsd: 2,
          liquidityUsd: 1,
          change24h: null,
        },
        {
          mint: "NoPrice",
          known: true,
          name: "Nope",
          symbol: "NO",
          priceUsd: null,
          liquidityUsd: 4,
          change24h: null,
        },
      ],
      {
        data: {
          attributes: {
            token_prices: { HasPrice: "9", NoPrice: "0.5" },
            h24_price_change_percentage: { HasPrice: "1", NoPrice: "3.5" },
          },
        },
      },
    );

    assert.equal(quotes[0]?.priceUsd, 2);
    assert.equal(quotes[0]?.change24h, 1);
    assert.equal(quotes[1]?.priceUsd, 0.5);
    assert.equal(quotes[1]?.change24h, 3.5);
  });
});

describe("fetchMarket", () => {
  it("calls CoinGecko once per 30 mints and builds the demo URL", async () => {
    const calls: string[][] = [];
    const client: TokenBatchClient = {
      async getTokenBatch(addresses) {
        calls.push(addresses);
        return { data: [] };
      },
    };
    const mints = Array.from({ length: COINGECKO_BATCH_SIZE + 1 }, (_, index) => `Mint${index}`);

    const quotes = await fetchMarket(mints, client);

    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.length, 30);
    assert.deepEqual(calls[1], ["Mint30"]);
    assert.equal(quotes.length, 31);
    assert.equal(quotes.every((quote) => quote.known === false), true);
    assert.equal(
      tokenBatchUrl(["MintA", "MintB"]),
      "https://api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/MintA,MintB?include=top_pools",
    );
  });

  it("asks the simple price endpoint only for mints that still have no price", async () => {
    const simpleCalls: string[][] = [];
    const client: TokenBatchClient = {
      async getTokenBatch() {
        return {
          data: [
            {
              type: "token",
              attributes: { address: "HasPrice", name: "Has", symbol: "HAS", price_usd: "2", total_reserve_in_usd: "1" },
            },
            {
              type: "token",
              attributes: { address: "NoPrice", name: "Nope", symbol: "NO", price_usd: null, total_reserve_in_usd: "4" },
              relationships: { top_pools: { data: [] } },
            },
          ],
        };
      },
      async getSimplePrices(addresses) {
        simpleCalls.push(addresses);
        return {
          data: {
            attributes: {
              token_prices: { NoPrice: "0.5" },
              h24_price_change_percentage: { NoPrice: "3.5" },
            },
          },
        };
      },
    };

    const quotes = await fetchMarket(["HasPrice", "NoPrice"], client);

    assert.deepEqual(simpleCalls, [["NoPrice"]]);
    assert.equal(quotes.find((quote) => quote.mint === "HasPrice")?.priceUsd, 2);
    assert.equal(quotes.find((quote) => quote.mint === "NoPrice")?.priceUsd, 0.5);
    assert.equal(quotes.find((quote) => quote.mint === "NoPrice")?.change24h, 3.5);
  });
});
