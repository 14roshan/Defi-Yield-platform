"use client";

import { createContext, useContext } from "react";
import { useAccount } from "wagmi";
import { DEFAULT_CHAIN_ID, getDeployment, type ChainId } from "@/lib/contracts";

/** Which network to show when no wallet is connected. */
export const ViewChainContext = createContext<{
  viewChainId: ChainId;
  setViewChainId: (chainId: ChainId) => void;
}>({ viewChainId: DEFAULT_CHAIN_ID, setViewChainId: () => {} });

/**
 * A connected wallet decides the network; otherwise the one picked in the header.
 * `unsupported` means the wallet is on a chain nothing is deployed to.
 */
export function useDeployment() {
  const { chainId: walletChainId, isConnected } = useAccount();
  const { viewChainId, setViewChainId } = useContext(ViewChainContext);

  const chainId = (isConnected && walletChainId ? walletChainId : viewChainId) as ChainId;
  const deployment = getDeployment(chainId);

  return {
    chainId,
    deployment,
    unsupported: isConnected && deployment === undefined,
    setViewChainId,
  };
}
