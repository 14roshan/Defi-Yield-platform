import { createConfig, http, injected } from "wagmi";
import { hardhat, sepolia } from "wagmi/chains";

/**
 * Both demo networks. The injected connector talks to MetaMask, so no
 * WalletConnect project id is needed and the local demo runs offline.
 *
 * Sepolia falls back to a public endpoint, which is rate-limited. Set
 * NEXT_PUBLIC_SEPOLIA_RPC_URL to your own provider for a smoother demo. That
 * value reaches the browser, so use a key you are willing to expose.
 */
const sepoliaRpc = process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL;

export const config = createConfig({
  chains: [hardhat, sepolia],
  connectors: [injected()],
  transports: {
    // `batch` puts the many small reads behind one HTTP request per poll.
    [hardhat.id]: http("http://127.0.0.1:8545", { batch: true }),
    [sepolia.id]: http(sepoliaRpc, { batch: true }),
  },
  // The local node mines every second; Sepolia every twelve or so.
  pollingInterval: { [hardhat.id]: 1_000, [sepolia.id]: 12_000 },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
