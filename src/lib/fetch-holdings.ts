// Asks a Solana RPC for every token account a wallet owns.

import { PublicKey, type Connection } from "@solana/web3.js";
import { holdingsFromParsedAccounts, type Holding, type ParsedTokenAccount } from "./holdings";

export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export class InvalidWalletAddressError extends Error {
  constructor() {
    super("That is not a Solana wallet address.");
    this.name = "InvalidWalletAddressError";
  }
}

// The route passes a web3.js Connection. Tests pass a small fake with the same method.
export type TokenAccountReader = {
  getParsedTokenAccountsByOwner(
    owner: PublicKey,
    filter: { programId: PublicKey },
  ): Promise<{ value: ParsedTokenAccount[] }>;
};

export async function fetchHoldings(address: string, reader: TokenAccountReader): Promise<Holding[]> {
  let owner: PublicKey;
  try {
    owner = new PublicKey(address);
  } catch {
    throw new InvalidWalletAddressError();
  }

  const [classic, token2022] = await Promise.all([
    reader.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey(TOKEN_PROGRAM_ID) }),
    reader.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey(TOKEN_2022_PROGRAM_ID) }),
  ]);

  return holdingsFromParsedAccounts([...classic.value, ...token2022.value]);
}

export function connectionReader(connection: Connection): TokenAccountReader {
  return {
    getParsedTokenAccountsByOwner(owner, filter) {
      return connection.getParsedTokenAccountsByOwner(owner, filter);
    },
  };
}
