import { chainName } from "@/lib/contracts";

/** Shown when the vault cannot be read on the selected network. */
export function ChainNotice({ chainId, unsupported }: { chainId: number; unsupported: boolean }) {
  return (
    <div className="mt-6 rounded-panel border border-coral/50 bg-coral/10 px-5 py-4 text-sm">
      {unsupported ? (
        <>
          <p className="font-semibold text-coral">
            This vault is not deployed on your wallet&apos;s network.
          </p>
          <p className="mt-1 text-muted">Switch networks using the selector above.</p>
        </>
      ) : (
        <>
          <p className="font-semibold text-coral">Cannot reach {chainName(chainId)}.</p>
          <p className="mt-1 text-muted">
            For the local network, run <code className="figures text-chalk">npm run node</code> in
            the contracts folder, then{" "}
            <code className="figures text-chalk">npm run deploy:local</code> in a second terminal.
          </p>
        </>
      )}
    </div>
  );
}
