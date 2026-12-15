"use client";

// Home screen: paste an address or connect Phantom, then show that wallet's tokens.

import dynamic from "next/dynamic";
import Image from "next/image";
import { useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SceneEffects } from "@/components/SceneEffects";
import { isHoldingList, type Holding } from "@/lib/holdings";
import { isMarketQuoteList, tokenRows, type MarketQuote, type TokenRow } from "@/lib/market";

const ConnectWalletButton = dynamic(
  () => import("@/components/connect-wallet-button").then((mod) => mod.ConnectWalletButton),
  { ssr: false, loading: () => <div className="connect-slot" aria-hidden="true" /> },
);

function shortMint(mint: string): string {
  if (mint.length <= 12) return mint;
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

function formatAmount(amount: number): string {
  return amount.toLocaleString("en-US", { maximumFractionDigits: 9 });
}

function formatUsd(value: number | null): string {
  if (value === null) return "—";
  const abs = Math.abs(value);
  const digits = abs === 0 || abs >= 1 ? 2 : abs >= 0.000001 ? 6 : 12;
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: digits === 2 ? 2 : 0,
    maximumFractionDigits: digits,
  })}`;
}

function shadowTotal(rows: TokenRow[]): number | null {
  const valued = rows.filter((row) => row.shadowValue !== null);
  if (valued.length === 0) return null;
  return valued.reduce((sum, row) => sum + (row.shadowValue ?? 0), 0);
}

function truthWidth(real: number | null, shadow: number | null): string {
  if (real === null || shadow === null || shadow === 0) return "0%";
  const pct = Math.min(100, Math.max(0, (real / shadow) * 100));
  return `${pct}%`;
}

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
      setScannedAddress(null);
      setError(result.error);
      return;
    }
    setHoldings(result.holdings);
    setQuotes(result.quotes);
    setScannedAddress(scanned);
    setError(null);
  }, []);

  const scan = useCallback(
    async (nextAddress: string) => {
      const trimmed = nextAddress.trim();
      const id = ++requestId.current;
      if (!trimmed) {
        setHoldings(null);
        setQuotes(null);
        setScannedAddress(null);
        setError("Paste a wallet address or connect Phantom.");
        return;
      }

      setLoading(true);
      setError(null);
      const result = await loadScan(trimmed);
      if (id !== requestId.current) return;
      showResult(result, trimmed);
      setLoading(false);
    },
    [showResult],
  );

  useEffect(() => {
    if (!walletAddress) return;
    const id = ++requestId.current;
    let cancelled = false;
    loadScan(walletAddress).then((result) => {
      if (cancelled || id !== requestId.current) return;
      showResult(result, walletAddress);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [showResult, walletAddress]);

  const rows: TokenRow[] | null = holdings && quotes ? tokenRows(holdings, quotes) : null;
  const shownShadow = rows ? shadowTotal(rows) : null;

  const scanned = rows !== null && scannedAddress !== null;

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
                <div className="z1 t-title">{scanned ? "Appraisal" : "How an appraisal reads"}</div>

                {scanned ? (
                  rows.length === 0 ? (
                    <p className="hint">No tokens with a balance.</p>
                  ) : (
                    <div>
                      <p className="z2 summary">
                        Your wallet shows <span className="shadow">{formatUsd(shownShadow)}</span>. Right now, it would
                        sell for <span className="real">{formatUsd(null)}</span>.
                      </p>
                      <div className="z1 list">
                        {rows.map((row) => (
                          <div className="row" key={row.mint} title={row.mint}>
                            <div className="nm">
                              {row.known ? (row.name ?? row.symbol ?? "Unidentified item") : "Unidentified item"}
                              <small>
                                {row.known && row.symbol ? row.symbol : shortMint(row.mint)} · {formatAmount(row.amount)}
                              </small>
                            </div>
                            <div className="n">
                              <span className="shadow">{formatUsd(row.shadowValue)}</span>
                            </div>
                            <div className="n">
                              <span className="real">{formatUsd(null)}</span>
                            </div>
                            <div />
                            <div className="meta">
                              <div className="bar" role="img" aria-label="Truth">
                                <span style={{ width: truthWidth(null, row.shadowValue) }} />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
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
                    <div className="z2 truth">
                      <div className="bar" role="img" aria-label="Real value is 12% of the shadow">
                        <span style={{ width: "12%" }} />
                      </div>
                      <span className="pct">88% illusion</span>
                      <span className="tag parts">Sell in parts</span>
                    </div>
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
            <a className="logo-link" href="https://www.coingecko.com" target="_blank" rel="noopener">
              <Image src="/logos/coingecko.png" alt="CoinGecko" width={200} height={200} />
            </a>
          </div>
          <div>Data by Coingecko API · Quotes are estimates and may change before you sign.</div>
        </footer>
      </div>
    </>
  );
}
