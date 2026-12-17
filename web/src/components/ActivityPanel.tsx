"use client";

import { Panel, PanelTitle } from "./ui";
import { explorerUrl, type Deployment } from "@/lib/contracts";
import type { Entry } from "@/hooks/useActivity";
import { formatAsset, shortAddress } from "@/lib/format";

export function ActivityPanel({
  entries,
  deployment,
  loading,
  unavailable,
}: {
  entries: Entry[] | undefined;
  deployment: Deployment | undefined;
  loading: boolean;
  /** The node refused the log query, so there is no history to show. */
  unavailable?: boolean;
}) {
  const link = (hash: string) => explorerUrl(deployment, "tx", hash);

  return (
    <Panel>
      <PanelTitle>Vault activity</PanelTitle>
      {!entries?.length ? (
        <p className="px-5 py-5 text-sm text-ink-soft">
          {loading
            ? "Reading the vault's history…"
            : unavailable
              ? "This RPC endpoint will not serve log queries over more than a few blocks, so the history cannot be read. Every figure above comes from contract reads and is unaffected."
              : "Nothing yet. The first deposit will show up here."}
        </p>
      ) : (
        <ul className="px-5 py-2">
          {entries.slice(0, 8).map((entry) => (
            <li
              key={entry.id}
              className="flex items-baseline justify-between gap-4 border-b border-rule-soft py-2.5 text-sm last:border-b-0"
            >
              <span>
                {link(entry.hash) ? (
                  <a
                    href={link(entry.hash)!}
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-rule underline-offset-2 hover:decoration-ink"
                  >
                    {entry.kind}
                  </a>
                ) : (
                  entry.kind
                )}
                <span className="figures ml-2 text-xs text-ink-soft">
                  {entry.owner ? shortAddress(entry.owner) : "to the platform"}
                </span>
              </span>
              <span className={`figures whitespace-nowrap ${entry.owner ? "" : "text-seal"}`}>
                {formatAsset(entry.assets)}
                <span className="ml-1 text-ink-soft">USDC</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
