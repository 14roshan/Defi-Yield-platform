"use client";

import { LedgerRow, Panel, PanelTitle } from "./ui";
import type { VaultData } from "@/hooks/useVault";
import { formatAsset, formatShares, formatYieldPeriod } from "@/lib/format";

export function PositionPanel({ data, connected }: { data: VaultData; connected: boolean }) {
  // Worth comes from the per-block read, not the slower event scan, so it is
  // right again the moment a deposit or withdrawal lands.
  const worth = data.positionValue;
  // Yield is what the position is worth beyond what went into it. The vault
  // records the cost of each position, so both halves come from the same
  // per-block read: no event log, and no waiting for one.
  const principal = data.principal;
  const earned =
    worth === undefined || principal === undefined
      ? undefined
      : worth > principal
        ? worth - principal
        : 0n;
  const period = data.secondsPerYear;
  const compressed = period !== undefined && period < 365n * 86_400n;
  return (
    <Panel>
      <PanelTitle>Your position</PanelTitle>
      {!connected ? (
        <p className="px-5 py-5 text-sm text-ink-soft">
          Connect a wallet to see what you hold here.
        </p>
      ) : (
        <div className="px-5 py-2">
          <LedgerRow label="Worth now" value={formatAsset(worth, 6)} unit="USDC" />
          <LedgerRow
            label="Yield earned"
            hint={compressed ? "accruing live" : "includes yield already withdrawn"}
            value={formatAsset(earned, 6)}
            unit="USDC"
            tone="engrave"
          />
          <LedgerRow label="Deposited" value={formatAsset(principal)} unit="USDC" />
          <LedgerRow label="Shares held" value={formatShares(data.shares)} unit="yUSDC" />
          <LedgerRow label="In your wallet" value={formatAsset(data.walletBalance)} unit="USDC" />
        </div>
      )}
      {connected && compressed ? (
        <p className="border-t border-rule px-5 py-3 text-xs text-ink-soft">
          Earning at the yearly rate every {formatYieldPeriod(period)}, so this figure moves while
          you watch. Withdraw at any time to take it out.
        </p>
      ) : null}
    </Panel>
  );
}
