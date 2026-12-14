"use client";

// Home screen: paste an address or connect Phantom, then show that wallet's tokens.

import dynamic from "next/dynamic";
import { useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isHoldingList, type Holding } from "@/lib/holdings";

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

type ScanResult = { ok: true; holdings: Holding[] } | { ok: false; error: string };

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
    return { ok: true, holdings: body };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}

export default function HomePage() {
  const { publicKey } = useWallet();
  const walletAddress = publicKey?.toBase58() ?? null;
  const [address, setAddress] = useState("");
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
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
      setScannedAddress(null);
      setError(result.error);
      return;
    }
    setHoldings(result.holdings);
    setScannedAddress(scanned);
    setError(null);
  }, []);

  const scan = useCallback(
    async (nextAddress: string) => {
      const trimmed = nextAddress.trim();
      const id = ++requestId.current;
      if (!trimmed) {
        setHoldings(null);
        setScannedAddress(null);
        setError("Paste a wallet address or connect Phantom.");
        return;
      }

      setLoading(true);
      setError(null);
      const result = await loadHoldings(trimmed);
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
    loadHoldings(walletAddress).then((result) => {
      if (cancelled || id !== requestId.current) return;
      showResult(result, walletAddress);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [showResult, walletAddress]);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Plato</h1>
        <p className="max-w-xl text-muted">
          A wallet shows a shadow of what tokens are worth. This step lists the tokens. Next, Plato
          compares that shadow with what you can actually sell them for.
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

      {holdings && scannedAddress ? (
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold">
              {holdings.length} {holdings.length === 1 ? "token" : "tokens"}
            </h2>
            <p className="truncate font-mono text-xs text-muted" title={scannedAddress}>
              {scannedAddress}
            </p>
          </div>
          {holdings.length === 0 ? (
            <p className="text-sm text-muted">No tokens with a balance.</p>
          ) : (
            <div className="max-h-[32rem] overflow-auto rounded-lg border border-line">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-panel text-muted">
                  <tr className="border-b border-line">
                    <th className="px-3 py-2 font-medium">Mint</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.map((holding) => (
                    <tr key={holding.mint} className="border-b border-line last:border-b-0">
                      <td className="px-3 py-2 font-mono" title={holding.mint}>
                        {shortMint(holding.mint)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{formatAmount(holding.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted">SPL tokens, including Token-2022. Native SOL is not listed yet.</p>
        </section>
      ) : null}
    </main>
  );
}
