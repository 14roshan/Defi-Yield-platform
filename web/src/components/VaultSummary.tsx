"use client";

import { Panel, LedgerRow } from "./ui";
import { formatAsset, formatBps, formatSharePrice, formatYieldPeriod } from "@/lib/format";
import type { VaultData } from "@/hooks/useVault";

/** Share price started at exactly 1 USDC, so growth is measured from there. */
function growthSinceLaunch(sharePrice: bigint | undefined) {
  if (sharePrice === undefined) return undefined;
  return (Number(sharePrice) / 1e6 - 1) * 100;
}

export function VaultSummary({ data }: { data: VaultData }) {
  const growth = growthSinceLaunch(data.sharePrice);
  const feeBps = data.performanceFeeBps ?? 0n;
  const netAprBps =
    data.aprBps === undefined ? undefined : data.aprBps - (data.aprBps * feeBps) / 10_000n;
  const period = data.secondsPerYear;
  // A real-length year needs no explanation; a compressed one does.
  const compressed = period !== undefined && period < 365n * 86_400n;

  return (
    <Panel className="flex flex-col">
      <div className="px-6 pt-7 pb-6">
        <p className="figures text-5xl leading-none tracking-tight text-ink sm:text-7xl">
          {formatSharePrice(data.sharePrice)}
        </p>
        <p className="mt-3 text-sm text-ink-soft">
          Test USDC for one yUSDC share
          {growth !== undefined && growth > 0.000001 ? (
            <span className="text-engrave">
              , up {growth.toLocaleString("en-US", { maximumFractionDigits: 4 })}% since launch
            </span>
          ) : null}
        </p>
      </div>

      <div className="border-t border-rule px-6 pt-2 pb-5">
        <LedgerRow
          label={compressed ? "Rate per simulated year" : "Net yearly rate"}
          hint="after the performance fee"
          value={formatBps(netAprBps)}
          tone="engrave"
        />
        <LedgerRow
          label="One simulated year"
          hint="demo speed, set by the admin"
          value={formatYieldPeriod(period)}
        />
        <LedgerRow label="Total in the vault" value={formatAsset(data.totalAssets)} unit="USDC" />
        <LedgerRow
          label="Lending rate"
          hint={compressed ? "paid per simulated year" : "simulated, set by the admin"}
          value={formatBps(data.aprBps)}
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
          tone="seal"
        />
      </div>

      {compressed ? (
        <p className="border-t border-rule bg-paper px-6 py-3 text-sm text-ink-soft">
          Test deployment: the lending pool treats {formatYieldPeriod(period)} of real time as a
          full year, so a deposit earns its yearly rate in that long. These are
          annual-equivalent figures for the demo, not a real annualised APY.
        </p>
      ) : null}

      {data.paused ? (
        <p className="border-t border-rule bg-paper px-6 py-3 text-sm text-seal">
          Deposits are paused. Withdrawals still work.
        </p>
      ) : null}
    </Panel>
  );
}
