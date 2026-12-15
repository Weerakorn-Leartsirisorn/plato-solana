import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PublicKey } from "@solana/web3.js";
import {
  fetchHoldings,
  InvalidWalletAddressError,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  type TokenAccountReader,
} from "./fetch-holdings";
import { MAX_TOKEN_ACCOUNTS, holdingsFromParsedAccounts, isHoldingList, type ParsedTokenAccount } from "./holdings";

const WALLET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function account(mint: string, raw: string, decimals: number): ParsedTokenAccount {
  return {
    account: {
      data: {
        parsed: {
          info: {
            mint,
            tokenAmount: {
              amount: raw,
              decimals,
              uiAmount: Number(raw) / 10 ** decimals,
              uiAmountString: String(Number(raw) / 10 ** decimals),
            },
          },
        },
      },
    },
  };
}

function fakeReader(byProgram: Record<string, ParsedTokenAccount[]>): TokenAccountReader & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async getParsedTokenAccountsByOwner(_owner, filter) {
      calls.push(filter.programId.toBase58());
      return { value: byProgram[filter.programId.toBase58()] ?? [] };
    },
  };
}

describe("holdingsFromParsedAccounts", () => {
  it("skips zero balances and broken rows", () => {
    const holdings = holdingsFromParsedAccounts([
      account("MintA", "0", 6),
      account("MintB", "nope", 6),
      { account: { data: {} } },
      account("MintC", "2500000", 6),
    ]);

    assert.deepEqual(holdings, [{ mint: "MintC", amount: 2.5, decimals: 6, rawAmount: "2500000" }]);
  });

  it("adds accounts that share a mint", () => {
    const holdings = holdingsFromParsedAccounts([
      account("MintA", "2", 0),
      account("MintA", "3", 0),
    ]);

    assert.deepEqual(holdings, [{ mint: "MintA", amount: 5, decimals: 0, rawAmount: "5" }]);
  });

  it("keeps the RPC raw amount string, not a rounded UI amount", () => {
    const raw = "9007199254740993";
    const holdings = holdingsFromParsedAccounts([account("Big", raw, 6)]);
    assert.equal(holdings[0]?.rawAmount, raw);
    assert.notEqual(holdings[0]?.rawAmount, String(Math.round((Number(raw) / 1_000_000) * 1_000_000)));
  });

  it("keeps the 300 largest token accounts", () => {
    const accounts = Array.from({ length: MAX_TOKEN_ACCOUNTS + 1 }, (_, index) =>
      account(`Mint${index}`, String(index + 1), 0),
    );

    const holdings = holdingsFromParsedAccounts(accounts);
    const amounts = holdings.map((holding) => holding.amount);

    assert.equal(holdings.length, MAX_TOKEN_ACCOUNTS);
    assert.equal(amounts.includes(1), false);
    assert.equal(Math.min(...amounts), 2);
  });

  it("checks a holdings list from the API", () => {
    assert.equal(isHoldingList([{ mint: "MintA", amount: 1, decimals: 0 }]), true);
    assert.equal(isHoldingList([{ mint: "MintA", amount: 1 }]), false);
    assert.equal(isHoldingList({ mint: "MintA" }), false);
  });
});

describe("fetchHoldings", () => {
  it("reads the Token program and Token-2022, then keeps that order", async () => {
    const reader = fakeReader({
      [TOKEN_PROGRAM_ID]: [account("ClassicMint", "1", 0)],
      [TOKEN_2022_PROGRAM_ID]: [account("NextMint", "4", 0)],
    });

    const holdings = await fetchHoldings(WALLET, reader);

    assert.deepEqual(
      reader.calls.sort(),
      [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].sort(),
    );
    assert.deepEqual(holdings, [
      { mint: "ClassicMint", amount: 1, decimals: 0, rawAmount: "1" },
      { mint: "NextMint", amount: 4, decimals: 0, rawAmount: "4" },
    ]);
  });

  it("sums the same mint across both programs", async () => {
    const reader = fakeReader({
      [TOKEN_PROGRAM_ID]: [account("MintA", "2", 0)],
      [TOKEN_2022_PROGRAM_ID]: [account("MintA", "8", 0)],
    });

    const holdings = await fetchHoldings(WALLET, reader);

    assert.deepEqual(holdings, [{ mint: "MintA", amount: 10, decimals: 0, rawAmount: "10" }]);
  });

  it("rejects a bad address before calling the RPC", async () => {
    const reader = fakeReader({});

    await assert.rejects(() => fetchHoldings("not-a-wallet", reader), InvalidWalletAddressError);
    assert.deepEqual(reader.calls, []);
  });

  it("passes the wallet address through to the RPC", async () => {
    let seen = "";
    const reader: TokenAccountReader = {
      async getParsedTokenAccountsByOwner(owner) {
        seen = owner.toBase58();
        return { value: [] };
      },
    };

    await fetchHoldings(WALLET, reader);

    assert.equal(seen, new PublicKey(WALLET).toBase58());
  });

  it("does not turn an RPC failure into an empty wallet", async () => {
    const reader: TokenAccountReader = {
      async getParsedTokenAccountsByOwner() {
        throw new Error("rpc down");
      },
    };

    await assert.rejects(() => fetchHoldings(WALLET, reader), /rpc down/);
  });
});
