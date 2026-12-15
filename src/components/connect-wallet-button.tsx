"use client";

// Phantom (and any other installed Solana wallet) connects through this button.

import { BaseWalletMultiButton } from "@solana/wallet-adapter-react-ui";

const labels = {
  "change-wallet": "Change wallet",
  connecting: "Connecting ...",
  "copy-address": "Copy address",
  copied: "Copied",
  disconnect: "Disconnect",
  "has-wallet": "Connect wallet",
  "no-wallet": "Connect wallet",
};

export function ConnectWalletButton() {
  return <BaseWalletMultiButton labels={labels} />;
}
