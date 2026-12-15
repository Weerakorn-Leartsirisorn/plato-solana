// Asks Jupiter what each token would sell for, one request at a time.

import {
  QUOTE_GAP_MS,
  USDC_MINT,
  interpretJupiter,
  usdcQuote,
  type QuoteRequest,
  type SellQuote,
} from "./quote";

export type JupiterResponse = { status: number; body: unknown };

export type JupiterClient = {
  order(mint: string, rawAmount: string): Promise<JupiterResponse>;
  quoteV1(mint: string, rawAmount: string): Promise<JupiterResponse>;
};

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function hasRoute(parsed: SellQuote | "retry" | "needs-taker"): parsed is SellQuote {
  return typeof parsed !== "string" && !parsed.noRoute;
}

// One Jupiter endpoint, with a single retry when it is rate limited.
async function askOnce(
  token: QuoteRequest,
  ask: (mint: string, rawAmount: string) => Promise<JupiterResponse>,
  sleep: (ms: number) => Promise<void>,
): Promise<SellQuote | "retry" | "needs-taker"> {
  let response = await ask(token.mint, token.rawAmount);
  if (response.status === 429) {
    await sleep(QUOTE_GAP_MS);
    response = await ask(token.mint, token.rawAmount);
  }
  return interpretJupiter(token.mint, response.status, response.body);
}

async function oneQuote(
  token: QuoteRequest,
  client: JupiterClient,
  sleep: (ms: number) => Promise<void>,
): Promise<SellQuote> {
  const fromOrder = await askOnce(token, (mint, rawAmount) => client.order(mint, rawAmount), sleep);
  if (hasRoute(fromOrder)) return fromOrder;
  // Swap V2 can fail when no taker is sent. The v1 quote does not need one.
  const fromQuote = await askOnce(token, (mint, rawAmount) => client.quoteV1(mint, rawAmount), sleep);
  if (hasRoute(fromQuote)) return fromQuote;
  return { mint: token.mint, realValue: null, noRoute: true };
}

export async function sellQuotes(
  tokens: QuoteRequest[],
  client: JupiterClient,
  sleep: (ms: number) => Promise<void> = pause,
): Promise<SellQuote[]> {
  const results: SellQuote[] = [];
  let quoted = 0;

  for (const token of tokens) {
    if (!/^\d+$/.test(token.rawAmount)) {
      results.push({ mint: token.mint, realValue: null, noRoute: true });
      continue;
    }
    if (token.mint === USDC_MINT) {
      results.push(usdcQuote(token.rawAmount));
      continue;
    }
    if (quoted > 0) await sleep(QUOTE_GAP_MS);
    results.push(await oneQuote(token, client, sleep));
    quoted += 1;
  }

  return results;
}
