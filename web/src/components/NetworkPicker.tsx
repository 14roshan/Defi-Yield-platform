"use client";

import { useAccount, useSwitchChain } from "wagmi";
import { chainName, DEPLOYED_CHAINS, type ChainId } from "@/lib/contracts";
import { useDeployment } from "@/hooks/useDeployment";

/** Switches the wallet when one is connected, otherwise just the view. */
export function NetworkPicker() {
  const { isConnected } = useAccount();
  const { switchChain } = useSwitchChain();
  const { chainId, unsupported, setViewChainId } = useDeployment();

  if (DEPLOYED_CHAINS.length < 2 && !unsupported) return null;

  return (
    <label className="flex items-center">
      <span className="sr-only">Network</span>
      <select
        value={unsupported ? "" : chainId}
        onChange={(event) => {
          const next = Number(event.target.value) as ChainId;
          if (isConnected) switchChain({ chainId: next });
          else setViewChainId(next);
        }}
        className={`rounded-panel border bg-card-2 px-2.5 py-2.5 text-sm font-medium hover:border-muted ${
          unsupported ? "border-coral text-coral" : "border-line text-chalk"
        }`}
      >
        {unsupported ? <option value="">Unsupported network</option> : null}
        {DEPLOYED_CHAINS.map((id) => (
          <option key={id} value={id}>
            {chainName(id)}
          </option>
        ))}
      </select>
    </label>
  );
}
