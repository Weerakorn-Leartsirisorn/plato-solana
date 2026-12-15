// POST /api/quote sells each token into USDC, one Jupiter call at a time.

import { NextResponse } from "next/server";
import { sellQuotes, type JupiterClient, type JupiterResponse } from "@/lib/fetch-quotes";
import { USDC_MINT, type QuoteRequest } from "@/lib/quote";

function readTokens(body: unknown): QuoteRequest[] | null {
  if (!Array.isArray(body)) return null;
  const tokens: QuoteRequest[] = [];
  for (const item of body) {
    if (typeof item !== "object" || item === null) return null;
    const row = item as { mint?: unknown; rawAmount?: unknown };
    if (typeof row.mint !== "string" || typeof row.rawAmount !== "string") return null;
    tokens.push({ mint: row.mint, rawAmount: row.rawAmount });
  }
  return tokens;
}

function jupiterClient(apiKey: string): JupiterClient {
  async function get(mint: string, rawAmount: string, url: string): Promise<JupiterResponse> {
    let status = 0;
    let text = "";
    try {
      const response = await fetch(url, {
        headers: { "x-api-key": apiKey, accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(4_000),
      });
      status = response.status;
      text = await response.text();
    } catch {
      text = "request failed";
    }
    console.log(JSON.stringify({ mint, rawAmount, url, status, body: text.slice(0, 300) }));
    let body: unknown = null;
    try {
      body = text === "" ? null : JSON.parse(text);
    } catch {
      body = null;
    }
    return { status, body };
  }

  return {
    order(mint, rawAmount) {
      const params = new URLSearchParams({
        inputMint: mint,
        outputMint: USDC_MINT,
        amount: rawAmount,
      });
      return get(mint, rawAmount, `https://api.jup.ag/swap/v2/order?${params}`);
    },
    quoteV1(mint, rawAmount) {
      const params = new URLSearchParams({
        inputMint: mint,
        outputMint: USDC_MINT,
        amount: rawAmount,
        slippageBps: "100",
      });
      return get(mint, rawAmount, `https://api.jup.ag/swap/v1/quote?${params}`);
    },
  };
}

export async function POST(request: Request) {
  const apiKey = process.env.JUPITER_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Add JUPITER_API_KEY to .env.local and restart the server." },
      { status: 500 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON list of tokens." }, { status: 400 });
  }

  const tokens = readTokens(body);
  if (!tokens) {
    return NextResponse.json({ error: "Send [{ mint, rawAmount }]." }, { status: 400 });
  }

  try {
    const quotes = await sellQuotes(tokens, jupiterClient(apiKey));
    return NextResponse.json(quotes);
  } catch {
    console.error("Failed to load Jupiter quotes");
    return NextResponse.json(
      { error: "Could not price a sale. Check JUPITER_API_KEY and try again." },
      { status: 500 },
    );
  }
}
