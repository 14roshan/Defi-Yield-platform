import deployments from "@/contracts.json";

/**
 * One entry per chain, written by contracts/scripts/deploy.ts. Deploying to one
 * network leaves the others in place, so the app can serve local and Sepolia.
 */

/** The chains wagmi is configured for; keep in step with lib/wagmi.ts. */
export type ChainId = 31337 | 11155111;

type Deployed = { address: `0x${string}`; abi: readonly unknown[] };

export type Deployment = {
  chainId: ChainId;
  network: string;
  startBlock: number;
  explorer: string | null;
  deployer: `0x${string}`;
  treasury: `0x${string}`;
  contracts: {
    USDCToken: Deployed;
    MockLendingPool: Deployed;
    YieldVault: Deployed;
    LendingStrategy: Deployed;
  };
};

const byChain = deployments as unknown as Record<string, Deployment>;

export const DEPLOYED_CHAINS = Object.keys(byChain)
  .map(Number)
  .filter((id) => Number.isFinite(id))
  .sort((a, b) => a - b) as ChainId[];

export const getDeployment = (chainId?: number): Deployment | undefined =>
  chainId === undefined ? undefined : byChain[String(chainId)];

export const DEFAULT_CHAIN_ID: ChainId = DEPLOYED_CHAINS[0] ?? 31337;

export const CHAIN_NAMES: Record<number, string> = {
  31337: "Hardhat local",
  11155111: "Sepolia",
};

export const chainName = (chainId: number) => CHAIN_NAMES[chainId] ?? `Chain ${chainId}`;

export const explorerUrl = (
  deployment: Deployment | undefined,
  kind: "tx" | "address",
  value: string,
) => (deployment?.explorer ? `${deployment.explorer}/${kind}/${value}` : null);

export const ASSET_DECIMALS = 6;
export const SHARE_DECIMALS = 18;
export const ASSET_SYMBOL = "USDC";
export const SHARE_SYMBOL = "yUSDC";
