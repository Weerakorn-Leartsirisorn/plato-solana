// GET /api/holdings?address=... returns the wallet's token balances.

import { Connection } from "@solana/web3.js";
import { NextResponse } from "next/server";
import { connectionReader, fetchHoldings, InvalidWalletAddressError } from "@/lib/fetch-holdings";

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address")?.trim() ?? "";
  if (!address) {
    return NextResponse.json({ error: "Paste a wallet address." }, { status: 400 });
  }

  const rpcUrl = process.env.SOLANA_RPC_URL;
  if (!rpcUrl) {
    return NextResponse.json(
      { error: "Add SOLANA_RPC_URL to .env.local and restart the server." },
      { status: 500 },
    );
  }

  try {
    const holdings = await fetchHoldings(address, connectionReader(new Connection(rpcUrl, "confirmed")));
    return NextResponse.json(holdings);
  } catch (error) {
    if (error instanceof InvalidWalletAddressError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Failed to load holdings");
    return NextResponse.json(
      { error: "Could not load tokens. Check SOLANA_RPC_URL and try again." },
      { status: 500 },
    );
  }
}
