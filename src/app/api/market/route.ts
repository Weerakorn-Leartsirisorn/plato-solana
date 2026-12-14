// POST /api/market { mints } returns CoinGecko price, liquidity, and 24h change.

import { NextResponse } from "next/server";
import { fetchMarket } from "@/lib/fetch-market";
import { simplePriceUrl, tokenBatchUrl } from "@/lib/market";

function readMints(body: unknown): string[] | null {
  if (typeof body !== "object" || body === null || !("mints" in body)) return null;
  const mints = body.mints;
  if (!Array.isArray(mints) || mints.some((mint) => typeof mint !== "string")) return null;
  return mints;
}

export async function POST(request: Request) {
  const apiKey = process.env.COINGECKO_DEMO_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Add COINGECKO_DEMO_API_KEY to .env.local and restart the server." },
      { status: 500 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON list of mints." }, { status: 400 });
  }

  const mints = readMints(body);
  if (!mints) {
    return NextResponse.json({ error: "Send { mints: string[] }." }, { status: 400 });
  }

  try {
    const quotes = await fetchMarket(mints, {
      async getTokenBatch(addresses) {
        const response = await fetch(tokenBatchUrl(addresses), {
          headers: {
            "x-cg-demo-api-key": apiKey,
            accept: "application/json",
          },
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`CoinGecko responded ${response.status}`);
        }
        return response.json() as Promise<unknown>;
      },
      async getSimplePrices(addresses) {
        const response = await fetch(simplePriceUrl(addresses), {
          headers: {
            "x-cg-demo-api-key": apiKey,
            accept: "application/json",
          },
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`CoinGecko responded ${response.status}`);
        }
        return response.json() as Promise<unknown>;
      },
    });
    return NextResponse.json(quotes);
  } catch {
    console.error("Failed to load CoinGecko prices");
    return NextResponse.json(
      { error: "Could not load prices. Check COINGECKO_DEMO_API_KEY and try again." },
      { status: 500 },
    );
  }
}
