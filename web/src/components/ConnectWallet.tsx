"use client";

import { ProviderNotFoundError, useAccount, useConnect, useDisconnect } from "wagmi";
import { Button } from "./ui";
import { shortAddress } from "@/lib/format";

export function ConnectWallet() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();

  if (!isConnected) {
    const connector = connectors[0];
    return (
      <Button
        onClick={() => connector && connect({ connector })}
        disabled={!connector || isPending}
      >
        {isPending
          ? "Connecting"
          : error instanceof ProviderNotFoundError
            ? "Install MetaMask first"
            : "Connect wallet"}
      </Button>
    );
  }

  return (
    <button
      onClick={() => disconnect()}
      title="Disconnect"
      className="figures whitespace-nowrap rounded-panel border border-rule px-3 py-2 text-sm text-ink-soft hover:border-ink-soft hover:text-ink"
    >
      {shortAddress(address)}
    </button>
  );
}
