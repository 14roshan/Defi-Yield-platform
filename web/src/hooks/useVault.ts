"use client";

import { useEffect } from "react";
import { useAccount, useBlockNumber, useReadContracts } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import type { Deployment } from "@/lib/contracts";
import { useMounted } from "./useMounted";

/**
 * Every figure on screen is read straight from the chain, re-read on each new
 * block, so no backend or indexer is involved.
 */
export function useVaultData(deployment: Deployment | undefined) {
  const { address } = useAccount();
  const queryClient = useQueryClient();
  // Reads start after hydration, so the first client render matches the server's.
  const mounted = useMounted();
  const chainId = deployment?.chainId;
  const { data: blockNumber } = useBlockNumber({ watch: true, chainId });

  const c = deployment?.contracts;
  const usdc = c && { address: c.USDCToken.address, abi: c.USDCToken.abi, chainId };
  const pool = c && { address: c.MockLendingPool.address, abi: c.MockLendingPool.abi, chainId };
  const vault = c && { address: c.YieldVault.address, abi: c.YieldVault.abi, chainId };
  const strategy = c && {
    address: c.LendingStrategy.address,
    abi: c.LendingStrategy.abi,
    chainId,
  };

  const globals = useReadContracts({
    contracts: [
      { ...vault!, functionName: "totalAssets" },
      { ...vault!, functionName: "sharePrice" },
      { ...vault!, functionName: "totalSupply" },
      { ...vault!, functionName: "performanceFeeBps" },
      { ...vault!, functionName: "depositCap" },
      { ...vault!, functionName: "paused" },
      { ...vault!, functionName: "pendingProfit" },
      { ...vault!, functionName: "pendingFee" },
      { ...vault!, functionName: "totalFeesCollected" },
      { ...vault!, functionName: "owner" },
      { ...pool!, functionName: "aprBps" },
      { ...pool!, functionName: "availableLiquidity" },
      { ...pool!, functionName: "secondsPerYear" },
      { ...pool!, functionName: "reserveShortfall" },
      { ...pool!, functionName: "totalSupplied" },
      { ...strategy!, functionName: "investedAssets" },
      { ...usdc!, functionName: "balanceOf", args: [deployment?.treasury] },
    ],
    query: { enabled: mounted && Boolean(deployment) },
  });

  const user = useReadContracts({
    contracts: [
      { ...usdc!, functionName: "balanceOf", args: [address] },
      { ...usdc!, functionName: "allowance", args: [address, vault?.address] },
      { ...vault!, functionName: "balanceOf", args: [address] },
      { ...vault!, functionName: "maxWithdraw", args: [address] },
      { ...vault!, functionName: "maxDeposit", args: [address] },
      { ...vault!, functionName: "principalOf", args: [address] },
    ],
    query: { enabled: mounted && Boolean(deployment && address) },
  });

  // Refresh on every new block so accruing yield is visible.
  useEffect(() => {
    if (blockNumber === undefined) return;
    queryClient.invalidateQueries({ queryKey: globals.queryKey });
    if (address) queryClient.invalidateQueries({ queryKey: user.queryKey });
    // queryKey identities are stable for fixed args.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockNumber, address, chainId]);

  // Held back until the client has hydrated. The header and the page both
  // read this, and the header commits first: without the gate its results
  // would be in the cache by the time the page hydrates, and the page would
  // render figures the server never sent.
  const g = mounted ? globals.data : undefined;
  const u = mounted ? user.data : undefined;
  const value = <T,>(entry: { status: string; result?: unknown } | undefined) =>
    entry?.status === "success" ? (entry.result as T) : undefined;

  return {
    isLoading: !mounted || globals.isLoading,
    /** Reads failed: no node running, or nothing deployed at these addresses. */
    unreachable: mounted && Boolean(deployment) && (globals.isError || g?.[0]?.status === "failure"),
    refetch: () => {
      globals.refetch();
      queryClient.invalidateQueries({ queryKey: ["activity"] });
      if (address) user.refetch();
    },

    totalAssets: value<bigint>(g?.[0]),
    sharePrice: value<bigint>(g?.[1]),
    totalShares: value<bigint>(g?.[2]),
    performanceFeeBps: value<bigint>(g?.[3]),
    depositCap: value<bigint>(g?.[4]),
    paused: value<boolean>(g?.[5]),
    pendingProfit: value<bigint>(g?.[6]),
    pendingFee: value<bigint>(g?.[7]),
    totalFeesCollected: value<bigint>(g?.[8]),
    owner: value<`0x${string}`>(g?.[9]),
    aprBps: value<bigint>(g?.[10]),
    poolLiquidity: value<bigint>(g?.[11]),
    /** Real seconds that the pool counts as one simulated year. */
    secondsPerYear: value<bigint>(g?.[12]),
    /** Interest owed beyond what the pool holds. Should always be zero. */
    reserveShortfall: value<bigint>(g?.[13]),
    poolSupplied: value<bigint>(g?.[14]),
    investedAssets: value<bigint>(g?.[15]),
    treasuryBalance: value<bigint>(g?.[16]),

    walletBalance: value<bigint>(u?.[0]),
    allowance: value<bigint>(u?.[1]),
    shares: value<bigint>(u?.[2]),
    positionValue: value<bigint>(u?.[3]),
    maxDeposit: value<bigint>(u?.[4]),
    /** What this holder put in, net of withdrawals: the cost of the position. */
    principal: value<bigint>(u?.[5]),
  };
}

export type VaultData = ReturnType<typeof useVaultData>;
