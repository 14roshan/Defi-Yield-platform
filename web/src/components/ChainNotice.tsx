import { chainName } from "@/lib/contracts";

/** Shown when the vault cannot be read on the selected network. */
export function ChainNotice({ chainId, unsupported }: { chainId: number; unsupported: boolean }) {
  return (
    <div className="mt-8 rounded-panel border border-seal bg-panel px-5 py-4 text-sm">
      {unsupported ? (
        <>
          <p className="font-medium text-seal">This vault is not deployed on your wallet&apos;s network.</p>
          <p className="mt-1 text-ink-soft">Switch networks using the selector above.</p>
        </>
      ) : (
        <>
          <p className="font-medium text-seal">Cannot reach {chainName(chainId)}.</p>
          <p className="mt-1 text-ink-soft">
            For the local network, run <code className="figures">npm run node</code> in the contracts
            folder, then <code className="figures">npm run deploy:local</code> in a second terminal.
          </p>
        </>
      )}
    </div>
  );
}
