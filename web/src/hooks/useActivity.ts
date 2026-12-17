"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { parseAbiItem } from "viem";
import type { Deployment } from "@/lib/contracts";
import { useMounted } from "./useMounted";

const depositEvent = parseAbiItem(
  "event Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares)",
);
const withdrawEvent = parseAbiItem(
  "event Withdraw(address indexed sender, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)",
);
const harvestEvent = parseAbiItem(
  "event Harvested(address indexed caller, uint256 profit, uint256 fee, uint256 totalAssetsAfter)",
);

export type Entry = {
  id: string;
  hash: string;
  kind: "Deposit" | "Withdraw" | "Fee collected";
  assets: bigint;
  owner?: string;
  block: bigint;
};

export type Activity = { entries: Entry[] };

/**
 * Reads the vault's own event log from the node, starting at the block it was
 * deployed in. A production build would index these; for a demo the chain is
 * the database.
 *
 * Some RPC plans cap `eth_getLogs` to a handful of blocks and refuse anything
 * wider, so this can fail on a public endpoint. Nothing else on the dashboard
 * depends on it: the figures all come from contract reads.
 */
export function useActivity(deployment: Deployment | undefined) {
  const chainId = deployment?.chainId;
  const publicClient = usePublicClient({ chainId });
  const mounted = useMounted();

  return useQuery({
    queryKey: ["activity", chainId],
    retry: false, // a plan that will not serve log queries will not start to
    enabled: mounted && Boolean(publicClient && deployment),
    placeholderData: keepPreviousData, // no flicker while it re-reads
    // Three log scans per run, so this is on a slow timer rather than every
    // block. A transaction refreshes it immediately through useVaultData.
    refetchInterval: chainId === 31337 ? 5_000 : 30_000,
    queryFn: async (): Promise<Activity> => {
      if (!publicClient || !deployment) return { entries: [] };
      const vault = {
        address: deployment.contracts.YieldVault.address,
        abi: deployment.contracts.YieldVault.abi,
      };
      // Scanning from the deployment block, not genesis: a public RPC would
      // refuse or crawl through the whole chain otherwise.
      const fromBlock = BigInt(deployment.startBlock);

      const toBlock = await publicClient.getBlockNumber({ cacheTime: 0 });

      const [deposits, withdrawals, harvests] = await Promise.all([
        publicClient.getLogs({ address: vault.address, event: depositEvent, fromBlock, toBlock }),
        publicClient.getLogs({ address: vault.address, event: withdrawEvent, fromBlock, toBlock }),
        publicClient.getLogs({ address: vault.address, event: harvestEvent, fromBlock, toBlock }),
      ]);

      const entries: Entry[] = [
        ...deposits.map((log) => ({
          id: `${log.transactionHash}-${log.logIndex}`,
          hash: log.transactionHash,
          kind: "Deposit" as const,
          assets: log.args.assets ?? 0n,
          owner: log.args.owner,
          block: log.blockNumber,
        })),
        ...withdrawals.map((log) => ({
          id: `${log.transactionHash}-${log.logIndex}`,
          hash: log.transactionHash,
          kind: "Withdraw" as const,
          assets: log.args.assets ?? 0n,
          owner: log.args.owner,
          block: log.blockNumber,
        })),
        ...harvests
          // Fees are also collected on each deposit and withdrawal, often for a
          // fraction of a cent. Only list the ones worth reading.
          .filter((log) => (log.args.fee ?? 0n) >= 10_000n)
          .map((log) => ({
            id: `${log.transactionHash}-${log.logIndex}`,
            hash: log.transactionHash,
            kind: "Fee collected" as const,
            assets: log.args.fee ?? 0n,
            block: log.blockNumber,
          })),
      ].sort((a, b) => Number(b.block - a.block));

      return { entries };
    },
  });
}
