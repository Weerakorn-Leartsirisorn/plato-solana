"use client";

// Home screen: paste an address or connect Phantom, then show that wallet's tokens.

import dynamic from "next/dynamic";
import { useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isHoldingList, type Holding } from "@/lib/holdings";
import { isMarketQuoteList, tokenRows, type MarketQuote, type TokenRow } from "@/lib/market";

const ConnectWalletButton = dynamic(
  () => import("@/components/connect-wallet-button").then((mod) => mod.ConnectWalletButton),
  { ssr: false, loading: () => <div className="h-11 w-40 rounded-lg bg-panel" /> },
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

function formatChange(value: number | null): string {
  if (value === null) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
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

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Plato</h1>
        <p className="max-w-xl text-muted">
          Shadow value is the token amount times the CoinGecko price. Real sale value comes next.
        </p>
      </header>

      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          void scan(address);
        }}
      >
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm text-muted">Wallet address</span>
          <input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Paste a Solana address"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            className="h-11 w-full rounded-lg border border-line bg-panel px-3 font-mono text-sm outline-none focus:border-accent"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-[#1c140c] disabled:opacity-60"
        >
          {loading ? "Scanning…" : "Scan"}
        </button>
        <ConnectWalletButton />
      </form>

      {error ? <p className="text-sm text-[#e7a08a]">{error}</p> : null}

      {rows && scannedAddress ? (
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold">
              {rows.length} {rows.length === 1 ? "token" : "tokens"}
            </h2>
            <p className="truncate font-mono text-xs text-muted" title={scannedAddress}>
              {scannedAddress}
            </p>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-muted">No tokens with a balance.</p>
          ) : (
            <div className="max-h-[32rem] overflow-auto rounded-lg border border-line">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead className="sticky top-0 bg-panel text-muted">
                  <tr className="border-b border-line">
                    <th className="px-3 py-2 font-medium">Token</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                    <th className="px-3 py-2 text-right font-medium">Price</th>
                    <th className="px-3 py-2 text-right font-medium">Shadow value</th>
                    <th className="px-3 py-2 text-right font-medium">Liquidity</th>
                    <th className="px-3 py-2 text-right font-medium">24h change</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.mint} className="border-b border-line last:border-b-0">
                      <td className="px-3 py-2" title={row.mint}>
                        <div>{row.known ? (row.name ?? row.symbol ?? "Unknown") : "Unknown"}</div>
                        <div className="font-mono text-xs text-muted">
                          {row.known && row.symbol ? row.symbol : shortMint(row.mint)}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{formatAmount(row.amount)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatUsd(row.priceUsd)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatUsd(row.shadowValue)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatUsd(row.liquidityUsd)}</td>
                      <td
                        className={`px-3 py-2 text-right font-mono ${
                          row.change24h === null ? "" : row.change24h < 0 ? "text-[#e7a08a]" : "text-accent"
                        }`}
                      >
                        {formatChange(row.change24h)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted">SPL tokens, including Token-2022. Native SOL is not listed yet.</p>
        </section>
      ) : null}
      <footer className="text-xs text-muted">Data by Coingecko API</footer>
    </main>
  );
}
