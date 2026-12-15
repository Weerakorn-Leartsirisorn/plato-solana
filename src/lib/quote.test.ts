import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sellQuotes, type JupiterClient } from "./fetch-quotes";
import {
  MAX_APPRAISED,
  QUOTE_GAP_MS,
  USDC_MINT,
  mintsToAppraise,
  formatRowUsd,
  formatTokenAmount,
  formatUsd,
  illusionPercent,
  interpretJupiter,
  isDustValue,
  optionTag,
  realValueFromOutAmount,
  truthWidth,
} from "./quote";

describe("mintsToAppraise", () => {
  it("keeps the first 15 mints in shadow order", () => {
    const mints = Array.from({ length: MAX_APPRAISED + 3 }, (_, index) => `Mint${index}`);
    assert.deepEqual(mintsToAppraise(mints), mints.slice(0, MAX_APPRAISED));
    assert.deepEqual(mintsToAppraise(["Only"]), ["Only"]);
  });
});

describe("interpretJupiter", () => {
  it("turns outAmount into USDC", () => {
    assert.equal(realValueFromOutAmount("41000000"), 41);
    const quote = interpretJupiter("Mint", 200, { outAmount: "41000000" });
    assert.deepEqual(quote, { mint: "Mint", realValue: 41, noRoute: false });
  });

  it("marks a missing route and a required taker", () => {
    assert.deepEqual(interpretJupiter("Mint", 400, { error: "NO_ROUTES_FOUND" }), {
      mint: "Mint",
      realValue: null,
      noRoute: true,
    });
    assert.equal(interpretJupiter("Mint", 400, { error: "taker is required" }), "needs-taker");
    assert.equal(interpretJupiter("Mint", 429, {}), "retry");
  });
});

describe("optionTag", () => {
  it("follows the illusion bands", () => {
    assert.equal(illusionPercent(100, 95), 5);
    assert.equal(optionTag({ known: true, shadow: 100, real: 95, noRoute: false }).className, "sell");
    assert.equal(optionTag({ known: true, shadow: 100, real: 90, noRoute: false }).className, "parts");
    assert.equal(optionTag({ known: true, shadow: 100, real: 10, noRoute: false }).className, "parts");
    assert.equal(optionTag({ known: true, shadow: 100, real: 40, noRoute: false }).className, "parts");
    assert.equal(optionTag({ known: true, shadow: 160, real: 8, noRoute: false }).label, "Keep / Watch");
    assert.equal(optionTag({ known: true, shadow: 10, real: 0.5, noRoute: false }).label, "Keep / Watch");
    assert.equal(optionTag({ known: true, shadow: 100, real: 0.49, noRoute: false }).label, "Burn (no buyers)");
    assert.equal(optionTag({ known: true, shadow: 100, real: 5, noRoute: false }).label, "Keep / Watch");
    assert.equal(optionTag({ known: true, shadow: 100, real: 95, noRoute: true }).className, "burn");
    assert.equal(optionTag({ known: true, shadow: 100, real: null, noRoute: true }).className, "burn");
    assert.equal(optionTag({ known: false, shadow: null, real: null, noRoute: true }).className, "burn");
  });

  it("clamps the truth bar and illusion", () => {
    assert.equal(truthWidth(41, 340), `${(41 / 340) * 100}%`);
    assert.equal(truthWidth(200, 100), "100%");
    assert.equal(truthWidth(null, 100), "0%");
    assert.equal(illusionPercent(100, 150), 0);
    assert.equal(illusionPercent(100, 0), 100);
    assert.equal(formatUsd(null), "—");
    assert.equal(formatUsd(1234.5), "$1,234.50");
    assert.equal(formatUsd(0.42), "$0.42");
    assert.equal(formatUsd(0.009), "< $0.01");
    assert.equal(formatUsd(1_200_000), "$1.2M");
    assert.equal(formatUsd(48_700_000_000), "$48.7B");
    assert.equal(formatUsd(605_300_000_000_000), "$605.3T");
    assert.equal(formatUsd(1e15), `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(1e15)}`);
    assert.equal(formatUsd(1e15 + 1), "> $1Q");
    assert.equal(formatRowUsd(65_366.93), "$65.4K");
    assert.equal(formatRowUsd(1_200_000), "$1.2M");
    assert.equal(formatRowUsd(1_012.41), "$1,012.41");
    assert.equal(formatRowUsd(9_999.99), "$9,999.99");
    assert.equal(formatTokenAmount(5_500_000_000), "5.5B");
    assert.equal(formatTokenAmount(240_100_000_000), "240.1B");
    assert.equal(formatTokenAmount(80_000_000_000_000), "80T");
    assert.equal(formatTokenAmount(1_012.416), "1,012.42");
    assert.equal(formatTokenAmount(50), "50");
    assert.equal(isDustValue(0.009, 0.001), true);
    assert.equal(isDustValue(2, 0.001), false);
  });
});

describe("sellQuotes", () => {
  it("prices USDC locally, spaces Jupiter calls, retries 429, and falls back when a taker is required", async () => {
    const waits: number[] = [];
    const calls: string[] = [];
    let fatcatTries = 0;
    const client: JupiterClient = {
      async order(mint) {
        calls.push(`v2:${mint}`);
        if (mint === "Fatcat") {
          fatcatTries += 1;
          if (fatcatTries === 1) return { status: 429, body: {} };
          return { status: 200, body: { outAmount: "10900000" } };
        }
        if (mint === "NeedsTaker") return { status: 400, body: { error: "taker is required" } };
        if (mint === "Failed") return { status: 400, body: { error: "Failed to get quotes" } };
        return { status: 400, body: { error: "NO_ROUTES_FOUND" } };
      },
      async quoteV1(mint) {
        calls.push(`v1:${mint}`);
        if (mint === "Dust") return { status: 400, body: { error: "NO_ROUTES_FOUND" } };
        return { status: 200, body: { outAmount: "5000000" } };
      },
    };

    const quotes = await sellQuotes(
      [
        { mint: USDC_MINT, rawAmount: "127110039" },
        { mint: "Fatcat", rawAmount: "115000000" },
        { mint: "NeedsTaker", rawAmount: "1000" },
        { mint: "Failed", rawAmount: "1000" },
        { mint: "Dust", rawAmount: "1" },
      ],
      client,
      async (ms) => {
        waits.push(ms);
      },
    );

    assert.deepEqual(quotes, [
      { mint: USDC_MINT, realValue: 127.110039, noRoute: false },
      { mint: "Fatcat", realValue: 10.9, noRoute: false },
      { mint: "NeedsTaker", realValue: 5, noRoute: false },
      { mint: "Failed", realValue: 5, noRoute: false },
      { mint: "Dust", realValue: null, noRoute: true },
    ]);
    assert.deepEqual(calls, [
      "v2:Fatcat",
      "v2:Fatcat",
      "v2:NeedsTaker",
      "v1:NeedsTaker",
      "v2:Failed",
      "v1:Failed",
      "v2:Dust",
      "v1:Dust",
    ]);
    assert.deepEqual(waits, [QUOTE_GAP_MS, QUOTE_GAP_MS, QUOTE_GAP_MS, QUOTE_GAP_MS]);
  });
});
