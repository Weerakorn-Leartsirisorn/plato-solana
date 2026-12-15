# Plato

**Your wallet shows shadows. Plato shows what's real.**

Plato is a Solana web app for everyday token holders. Paste an address or connect a wallet, and Plato appraises every token in it: what the wallet *shows* it is worth, and what it would *actually sell for* right now.

- Live app: TODO
- Demo video: TODO
- Track: Consumer Apps · Long Tail Hackathon (Superteam × CoinGecko)

---

## The problem

Most Solana wallets are full of long-tail tokens: airdrops, old memecoins, tokens someone sent without asking. Wallets show a price for many of them, but that price comes from tiny pools. Try to sell, and the money isn't there.

Holders can't tell which tokens are worth something, which are slowly dying, and which can't be sold at all.

## What Plato does

For every token in a wallet, Plato shows:

| | Meaning |
|---|---|
| **Shadow** | Amount held × listed price. What the wallet shows. |
| **Real** | What selling the full amount into USDC would return right now, from a live quote. |
| **Truth bar** | Real as a share of Shadow. Full bar = the price is real. Empty bar = it's an illusion. |
| **Option** | Sell · Sell in parts · Keep / Watch · Burn (no buyers). Options, not advice. |

It also flags **phantom prices**: tokens whose listed value is more than 10× the liquidity in their pools. They can never be sold at that price, so Plato leaves them out of the totals and says so.

Example (Solana incinerator address `1nc1nerator11111111111111111111111111111111`):

> Your wallet shows **$120,596**. Right now, it would sell for **$24,656**.
> 82 items have phantom prices and were left out.

## How it works

```
Wallet address
   │
   ├─ Solana RPC (Helius) ── getParsedTokenAccountsByOwner (Token + Token-2022)
   │
   ├─ CoinGecko API (onchain DEX endpoints) ── price, liquidity, 24h change per mint
   │        → Shadow value, phantom-price check
   │
   └─ Jupiter Swap API ── quote: sell the full held amount → USDC
            → Real value, Illusion %, Option
```

- Long-tail coverage comes from CoinGecko's onchain endpoints, which look tokens up by mint address, not just listed coins.
- Quotes run one at a time within Jupiter's free rate limit; the largest 15 holdings are appraised first.
- Raw amounts use BigInt so very large balances don't lose precision.
- All API calls go through Next.js server routes. No keys reach the browser.

## Safety

- **Non-custodial.** Plato never holds funds or keys. Any transaction is signed by the user in their own wallet.
- **Estimates.** Quotes can change before signing; the app says so on every result.
- **No advice.** Labels are options based on liquidity, not recommendations.

## Tech

Next.js (App Router) · TypeScript · @solana/web3.js · Solana Wallet Adapter · CoinGecko API (Demo plan) · Jupiter Swap API · Helius RPC · Vercel

## Run locally

```bash
git clone TODO
cd plato-solana
npm install
cp .env.example .env.local   # then fill in the keys
npm run dev
```

`.env.local`:

```
COINGECKO_DEMO_API_KEY=
JUPITER_API_KEY=
SOLANA_RPC_URL=   # Helius mainnet URL
```

## Credits

Data by CoinGecko API. Built on Solana. Quotes by Jupiter.

Team: TODO