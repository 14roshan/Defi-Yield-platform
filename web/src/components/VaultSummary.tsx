"use client";

import { Panel, PanelTitle, LedgerRow } from "./ui";
import { formatAsset, formatBps, formatSharePrice, formatYieldPeriod } from "@/lib/format";
import type { VaultData } from "@/hooks/useVault";

/** Share price started at exactly 1 USDC, so growth is measured from there. */
function growthSinceLaunch(sharePrice: bigint | undefined) {
  if (sharePrice === undefined) return undefined;
  return (Number(sharePrice) / 1e6 - 1) * 100;
}

export function VaultSummary({ data }: { data: VaultData }) {
  const growth = growthSinceLaunch(data.sharePrice);
  const period = data.secondsPerYear;
  // A real-length year needs no explanation; a compressed one does.
  const compressed = period !== undefined && period < 365n * 86_400n;

  return (
    <Panel>
      <PanelTitle>Vault details</PanelTitle>
      <div className="px-5 pt-2 pb-4">
        <LedgerRow
          label="Share price"
          hint={
            growth !== undefined && growth > 0.000001
              ? `up ${growth.toLocaleString("en-US", { maximumFractionDigits: 4 })}% since launch`
              : "test USDC for one yUSDC share"
          }
          value={formatSharePrice(data.sharePrice)}
          unit="USDC"
          tone={growth !== undefined && growth > 0.000001 ? "primary" : undefined}
        />
        <LedgerRow label="Total in the vault" value={formatAsset(data.totalAssets)} unit="USDC" />
        <LedgerRow
          label={compressed ? "Lending rate per simulated year" : "Lending rate"}
          hint="set by the admin"
          value={formatBps(data.aprBps)}
        />
        <LedgerRow
          label="One simulated year"
          hint="demo speed, set by the admin"
          value={formatYieldPeriod(period)}
        />
        <LedgerRow
          label="Deposit cap"
          value={data.depositCap === 0n ? "None" : formatAsset(data.depositCap, 0)}
          unit={data.depositCap === 0n ? undefined : "USDC"}
        />
        <LedgerRow
          label="Performance fee"
          hint="taken only from profit"
          value={formatBps(data.performanceFeeBps)}
          tone="danger"
        />
      </div>

      {compressed ? (
        <p className="border-t border-line px-5 py-3.5 text-xs leading-relaxed text-dim">
          Test deployment: the lending pool treats {formatYieldPeriod(period)} of real time as a
          full year, so a deposit earns its yearly rate in that long. These are annual-equivalent
          figures for the demo, not a real annualised APY.
        </p>
      ) : null}

      {data.paused ? (
        <p className="border-t border-line px-5 py-3.5 text-sm text-coral">
          Deposits are paused. Withdrawals still work.
        </p>
      ) : null}
    </Panel>
  );
}
