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
        className="whitespace-nowrap"
      >
        {isPending
          ? "Connecting"
          : error instanceof ProviderNotFoundError
            ? "Install MetaMask first"
            : "Connect Wallet"}
      </Button>
    );
  }

  return (
    <button
      onClick={() => disconnect()}
      title="Disconnect"
      className="figures flex items-center gap-2 whitespace-nowrap rounded-panel border border-line bg-card-2 px-3 py-2.5 text-sm font-medium text-chalk hover:border-muted"
    >
      <span className="size-2 rounded-full bg-mint" aria-hidden />
      {shortAddress(address)}
    </button>
  );
}
