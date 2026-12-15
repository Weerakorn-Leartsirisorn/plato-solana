"use client";

// Home screen: paste an address or connect Phantom, then show that wallet's tokens.

import dynamic from "next/dynamic";
import Image from "next/image";
import { useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SceneEffects } from "@/components/SceneEffects";
import { isHoldingList, type Holding } from "@/lib/holdings";
import { isMarketQuoteList, tokenRows, type MarketQuote, type TokenRow } from "@/lib/market";
import {
  USDC_MINT,
  formatRowUsd,
  formatTokenAmount,
  formatUsd,
  illusionPercent,
  isDustValue,
  isSellQuoteList,
  mintsToAppraise,
  optionTag,
  truthWidth,
  type SellQuote,
} from "@/lib/quote";

const ConnectWalletButton = dynamic(
  () => import("@/components/connect-wallet-button").then((mod) => mod.ConnectWalletButton),
  { ssr: false, loading: () => <div className="connect-slot" aria-hidden="true" /> },
);

function CoinGeckoCredit() {
  return (
    <p className="cg-attr">
      Data provided by{" "}
      <a href="https://www.coingecko.com" target="_blank" rel="noopener">
        CoinGecko
      </a>
    </p>
  );
}

function shortMint(mint: string): string {
  if (mint.length <= 12) return mint;
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

function shadowTotal(rows: TokenRow[]): number | null {
  const valued = rows.filter((row) => !row.phantom && row.shadowValue !== null);
  if (valued.length === 0) return rows.some((row) => row.phantom) ? 0 : null;
  return valued.reduce((sum, row) => sum + (row.shadowValue ?? 0), 0);
}

function realTotal(rows: TokenRow[], sales: Record<string, Sale>): number | null {
  const quoted = new Set(mintsToAppraise(rows.map((row) => row.mint)));
  const counted = rows.filter((row) => quoted.has(row.mint) && !row.phantom);
  if (counted.length === 0) return 0;
  let sum = 0;
  for (const row of counted) {
    const sale = sales[row.mint];
    if (!sale || sale.state === "wait") return null;
    if (row.shadowValue !== null && sale.realValue !== null) sum += sale.realValue;
  }
  return sum;
}

type Sale = { state: "wait" | "done"; realValue: number | null; noRoute: boolean };

type ScanResult =
  | { ok: true; holdings: Holding[]; quotes: MarketQuote[] }
  | { ok: false; error: string };

async function loadHoldings(address: string): Promise<ScanResult> {
  try {
    const response = await fetch(`/api/holdings?address=${encodeURIComponent(address)}`, {
      cache: "no-store",
    });
    const body: unknown = await response.json();
    if (!response.ok) {
      const message =
        typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
          ? body.error
          : "Could not load tokens.";
      return { ok: false, error: message };
    }
    if (!isHoldingList(body)) return { ok: false, error: "Could not read the token list." };
    return { ok: true, holdings: body, quotes: [] };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}

async function loadMarket(mints: string[]): Promise<{ ok: true; quotes: MarketQuote[] } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/market", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mints }),
      cache: "no-store",
    });
    const body: unknown = await response.json();
    if (!response.ok) {
      const message =
        typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
          ? body.error
          : "Could not load prices.";
      return { ok: false, error: message };
    }
    if (!isMarketQuoteList(body)) return { ok: false, error: "Could not read prices." };
    return { ok: true, quotes: body };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}

async function loadOneQuote(holding: Holding): Promise<SellQuote> {
  const missed = { mint: holding.mint, realValue: null, noRoute: true };
  try {
    const response = await fetch("/api/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([{ mint: holding.mint, rawAmount: holding.rawAmount }]),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const body: unknown = await response.json();
    if (!response.ok || !isSellQuoteList(body) || !body[0] || body[0].noRoute || body[0].realValue === null) {
      return missed;
    }
    return body[0];
  } catch {
    return missed;
  }
}

async function loadScan(address: string): Promise<ScanResult> {
  const holdingsResult = await loadHoldings(address);
  if (!holdingsResult.ok) return holdingsResult;
  if (holdingsResult.holdings.length === 0) return { ok: true, holdings: [], quotes: [] };
  const market = await loadMarket(holdingsResult.holdings.map((holding) => holding.mint));
  if (!market.ok) return market;
  return { ok: true, holdings: holdingsResult.holdings, quotes: market.quotes };
}

export default function HomePage() {
  const { publicKey } = useWallet();
  const walletAddress = publicKey?.toBase58() ?? null;
  const [address, setAddress] = useState("");
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [quotes, setQuotes] = useState<MarketQuote[] | null>(null);
  const [scannedAddress, setScannedAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sales, setSales] = useState<Record<string, Sale>>({});
  const [quoting, setQuoting] = useState<{ current: number; total: number } | null>(null);
  const [dustOpen, setDustOpen] = useState(false);
  const [skippedOpen, setSkippedOpen] = useState(false);
  const [seenWallet, setSeenWallet] = useState<string | null>(null);
  const requestId = useRef(0);

  if (walletAddress !== seenWallet) {
    setSeenWallet(walletAddress);
    if (walletAddress) {
      setAddress(walletAddress);
      setLoading(true);
      setError(null);
    }
  }

  const showResult = useCallback((result: ScanResult, scanned: string) => {
    if (!result.ok) {
      setHoldings(null);
      setQuotes(null);
      setSales({});
      setQuoting(null);
      setScannedAddress(null);
      setError(result.error);
      return;
    }
    setHoldings(result.holdings);
    setQuotes(result.quotes);
    setScannedAddress(scanned);
    setDustOpen(false);
    setSkippedOpen(false);
    setError(null);
  }, []);

  const fillSales = useCallback(async (id: number, nextHoldings: Holding[], nextQuotes: MarketQuote[]) => {
    const ranked = tokenRows(nextHoldings, nextQuotes);
    const topMints = new Set(mintsToAppraise(ranked.map((row) => row.mint)));
    const holdingsByMint = new Map(nextHoldings.map((holding) => [holding.mint, holding]));
    const topHoldings = ranked.flatMap((row) => {
      if (!topMints.has(row.mint)) return [];
      const holding = holdingsByMint.get(row.mint);
      return holding ? [holding] : [];
    });
    const initial: Record<string, Sale> = {};
    for (const holding of topHoldings) {
      initial[holding.mint] =
        holding.mint === USDC_MINT
          ? { state: "done", realValue: holding.amount, noRoute: false }
          : { state: "wait", realValue: null, noRoute: false };
    }
    setSales(initial);
    const need = topHoldings.filter((holding) => holding.mint !== USDC_MINT);
    if (need.length === 0) {
      setQuoting(null);
      return;
    }
    let finished = topHoldings.length - need.length;
    try {
      for (let index = 0; index < need.length; index += 1) {
        if (id !== requestId.current) return;
        const holding = need[index];
        if (!holding) continue;
        setQuoting({ current: finished + 1, total: topHoldings.length });
        if (index > 0) await new Promise((resolve) => setTimeout(resolve, 1100));
        if (id !== requestId.current) return;
        const quote = await loadOneQuote(holding);
        if (id !== requestId.current) return;
        setSales((current) => ({
          ...current,
          [holding.mint]: { state: "done", realValue: quote.realValue, noRoute: quote.noRoute },
        }));
        finished += 1;
      }
    } finally {
      if (id === requestId.current) {
        setSales((current) => {
          const next = { ...current };
          for (const holding of need) {
            const sale = next[holding.mint];
            if (!sale || sale.state === "wait") {
              next[holding.mint] = { state: "done", realValue: null, noRoute: true };
            }
          }
          return next;
        });
        setQuoting(null);
      }
    }
  }, []);

  const scan = useCallback(
    async (nextAddress: string) => {
      const trimmed = nextAddress.trim();
      const id = ++requestId.current;
      if (!trimmed) {
      setHoldings(null);
      setQuotes(null);
      setSales({});
      setQuoting(null);
      setScannedAddress(null);
      setError("Paste a wallet address or connect Phantom.");
      return;
    }

    setLoading(true);
    setQuoting(null);
    setDustOpen(false);
    setSkippedOpen(false);
    setError(null);
    const result = await loadScan(trimmed);
    if (id !== requestId.current) return;
    showResult(result, trimmed);
    setLoading(false);
    if (result.ok) void fillSales(id, result.holdings, result.quotes);
  },
  [fillSales, showResult],
);

  useEffect(() => {
    if (!walletAddress) return;
    const id = ++requestId.current;
    let cancelled = false;
    loadScan(walletAddress).then((result) => {
      if (cancelled || id !== requestId.current) return;
      showResult(result, walletAddress);
      setLoading(false);
      if (result.ok) void fillSales(id, result.holdings, result.quotes);
    });
    return () => {
      cancelled = true;
    };
  }, [fillSales, showResult, walletAddress]);

  const rows: TokenRow[] | null = holdings && quotes ? tokenRows(holdings, quotes) : null;
  const shownShadow = rows ? shadowTotal(rows) : null;
  const shownReal = rows ? realTotal(rows, sales) : null;

  const scanned = rows !== null && scannedAddress !== null;
  const topMints = new Set(mintsToAppraise((rows ?? []).map((row) => row.mint)));
  const mainRows = rows?.filter((row) => {
    if (!topMints.has(row.mint)) return false;
    const sale = sales[row.mint];
    return !(sale?.state === "done" && isDustValue(row.shadowValue, sale.realValue));
  });
  const dustRows = rows?.filter((row) => {
    if (!topMints.has(row.mint)) return false;
    const sale = sales[row.mint];
    return sale?.state === "done" && isDustValue(row.shadowValue, sale.realValue);
  });
  const skippedRows = rows?.filter((row) => !topMints.has(row.mint));

  function renderRow(row: TokenRow) {
    const sale = sales[row.mint];
    const pending = !sale || sale.state === "wait";
    const real = pending ? null : sale.realValue;
    const noRoute = !pending && sale.noRoute;
    const illusion = pending ? null : illusionPercent(row.shadowValue, real);
    const tag = pending
      ? null
      : optionTag({
          known: row.known,
          shadow: row.shadowValue,
          real,
          noRoute,
        });
    return (
      <div className="row" key={row.mint} title={row.mint}>
        <div className="nm">
          <span className="nm-name">
            {row.known ? (row.name ?? row.symbol ?? "Unidentified item") : "Unidentified item"}
          </span>
          <small>
            {row.known && row.symbol ? row.symbol : shortMint(row.mint)} · {formatTokenAmount(row.amount)}
          </small>
        </div>
        <div className="n">
          <span className="shadow">{formatRowUsd(row.shadowValue)}</span>
          {row.phantom ? <small className="phantom-label">phantom price</small> : null}
        </div>
        <div className="n">
          {pending ? (
            <span>…</span>
          ) : (
            <span className="real arrive" key={`${row.mint}-real`}>
              {formatRowUsd(real)}
            </span>
          )}
        </div>
        <div />
        <div className="meta">
          <div className="bar" role="img" aria-label={pending ? "Truth pending" : "Truth"}>
            <span style={{ width: pending ? "0%" : truthWidth(real, row.shadowValue) }} />
          </div>
          {illusion !== null ? <span className="pct">{Math.round(illusion)}% illusion</span> : null}
          {tag ? <span className={`tag ${tag.className}`}>{tag.label}</span> : null}
        </div>
      </div>
    );
  }

  return (
    <>
      <SceneEffects />
      <div className="ui">
        <header>
          <ConnectWalletButton />
        </header>

        <main>
          <section className="hero">
            <div className="title-wrap">
              <div className="title-shadow" aria-hidden="true">
                <span className="title-logo title-logo-shadow" />
                <span>Plato</span>
              </div>
              <span className="title-logo-glow">
                <span className="title-logo" aria-hidden="true" />
              </span>
              <h1 className="title">Plato</h1>
            </div>
            <p className="tagline">
              Your wallet shows shadows.
              <br />
              Plato shows what&apos;s <b>real</b>.
            </p>
            <form
              className="ask"
              onSubmit={(event) => {
                event.preventDefault();
                void scan(address);
              }}
            >
              <div className="ask-inner">
                <input
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="Paste a Solana address"
                  aria-label="Wallet address"
                  autoComplete="off"
                  spellCheck={false}
                />
                <button className="btn-gold" type="submit" disabled={loading}>
                  Appraise
                </button>
              </div>
            </form>
            <p className="hint">Move your light across the cave. The shadow follows.</p>
            {error ? <p className="hint" style={{ color: "var(--seal)" }}>{error}</p> : null}
          </section>

          <section className="stage" aria-label="Appraisal">
            <div className="float">
              <article className="tablet">
                <i className="c tl" />
                <i className="c tr" />
                <i className="c bl" />
                <i className="c br" />
                <div className="z1 t-title">{scanned ? "Appraisal" : "Example: how an appraisal reads"}</div>

                {scanned ? (
                  rows.length === 0 ? (
                    <p className="hint">No tokens found in this wallet.</p>
                  ) : (
                    <div>
                      <p className="z2 summary">
                        Your wallet shows <span className="shadow">{formatUsd(shownShadow)}</span>. Right now, it would
                        sell for{" "}
                        <span className={shownReal === null ? undefined : "real arrive"}>
                          {shownReal === null ? "…" : formatUsd(shownReal)}
                        </span>
                        {shownReal === null ? null : "."}
                      </p>
                      {rows.some((row) => row.phantom) ? (
                        <p className="phantom-note">
                          {rows.filter((row) => row.phantom).length} items have phantom prices: their pools hold far
                          less than their listed value, so they were left out.
                        </p>
                      ) : null}
                      {quoting ? <p className="hint">Appraising {quoting.current} of {quoting.total}…</p> : null}
                      <div className="z1 list">{mainRows?.map((row) => renderRow(row))}</div>
                      {dustRows && dustRows.length > 0 ? (
                        <div>
                          <button
                            type="button"
                            className="dust-toggle"
                            aria-expanded={dustOpen}
                            onClick={() => setDustOpen((open) => !open)}
                          >
                            Dust ({dustRows.length} items)
                          </button>
                          {dustOpen ? <div>{dustRows.map((row) => renderRow(row))}</div> : null}
                        </div>
                      ) : null}
                      {skippedRows && skippedRows.length > 0 ? (
                        <div>
                          <button
                            type="button"
                            className="dust-toggle"
                            aria-expanded={skippedOpen}
                            onClick={() => setSkippedOpen((open) => !open)}
                          >
                            Not appraised ({skippedRows.length} more items)
                          </button>
                          {skippedOpen ? (
                            <div>
                              {skippedRows.map((row) => (
                                <div className="row" key={row.mint} title={row.mint}>
                                  <div className="nm">
                                    <span className="nm-name">
                                      {row.known ? (row.name ?? row.symbol ?? "Unidentified item") : "Unidentified item"}
                                    </span>
                                    <small>
                                      {row.known && row.symbol ? row.symbol : shortMint(row.mint)} ·{" "}
                                      {formatTokenAmount(row.amount)}
                                    </small>
                                  </div>
                                  <div className="n">
                                    <span className="shadow">{formatRowUsd(row.shadowValue)}</span>
                                    {row.phantom ? <small className="phantom-label">phantom price</small> : null}
                                  </div>
                                  <div className="n">
                                    <span className="real">—</span>
                                  </div>
                                  <div />
                                  <div className="meta">
                                    <div className="bar" role="img" aria-label="Not appraised">
                                      <span style={{ width: "0%" }} />
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      <CoinGeckoCredit />
                    </div>
                  )
                ) : (
                  <div>
                    <div className="z1 item-name">
                      Sample token <small>1,000,000 held</small>
                    </div>
                    <div className="vals">
                      <div className="z1">
                        <span className="cap">Shadow</span>
                        <span className="shadow">$340</span>
                      </div>
                      <div className="z3">
                        <span className="cap">Real</span>
                        <span className="real">$41</span>
                      </div>
                    </div>
                    <p className="example-note">Illustrative numbers, not live data.</p>
                    <div className="z2 truth">
                      <div className="bar" role="img" aria-label="Real value is 12% of the shadow">
                        <span style={{ width: "12%" }} />
                      </div>
                      <span className="pct">88% illusion</span>
                      <span className="tag parts">Sell in parts</span>
                    </div>
                    <CoinGeckoCredit />
                  </div>
                )}
              </article>
            </div>
          </section>
        </main>

        <footer>
          <div className="partners">
            <span className="powered">Powered by</span>
            <a className="logo-link" href="https://solana.com" target="_blank" rel="noopener">
              <Image src="/logos/solana.png" alt="Solana" width={1200} height={1200} />
            </a>
            <span className="logo-divider" aria-hidden="true" />
            <a className="cg-brand" href="https://www.coingecko.com" target="_blank" rel="noopener">
              <span>On-chain data provided by</span>
              <Image
                className="cg-logo"
                src="/logos/coingecko-api-dark.png"
                alt="CoinGecko API"
                width={2000}
                height={363}
              />
            </a>
          </div>
          <div>
            Data provided by{" "}
            <a className="cg-link" href="https://www.coingecko.com" target="_blank" rel="noopener">
              CoinGecko
            </a>
            {" · "}
            Quotes are estimates and may change before you sign.
          </div>
        </footer>
      </div>
    </>
  );
}
