"use client";

import { Stat } from "./ui";
import type { VaultData } from "@/hooks/useVault";
import { formatAsset, formatBps, formatYieldPeriod } from "@/lib/format";

/** A figure with its unit kept small, so the number stays the thing you read. */
function Figure({ value, unit }: { value: string; unit?: string }) {
  return (
    <>
      {value}
      {/* An explicit space, so a long figure can wrap before its unit. */}
      {unit ? <>{" "}<span className="text-sm font-normal text-dim">{unit}</span></> : null}
    </>
  );
}

/**
 * The strip across the top: what this wallet holds on the left, what the
 * platform holds on the right. Every figure is a contract read.
 */
export function StatsBar({ data, connected }: { data: VaultData; connected: boolean }) {
  const worth = data.positionValue;
  const principal = data.principal;
  const earned =
    worth === undefined || principal === undefined
      ? undefined
      : worth > principal
        ? worth - principal
        : 0n;

  const feeBps = data.performanceFeeBps ?? 0n;
  const netAprBps =
    data.aprBps === undefined ? undefined : data.aprBps - (data.aprBps * feeBps) / 10_000n;
  // A day's share of the simulated year, which is what the rate is quoted over.
  const daily =
    worth === undefined || netAprBps === undefined
      ? undefined
      : (worth * netAprBps) / 10_000n / 365n;

  const period = data.secondsPerYear;
  const compressed = period !== undefined && period < 365n * 86_400n;

  return (
    <section className="mt-5 rounded-panel border border-line bg-card px-5 py-6 sm:px-7">
      <div className="grid gap-x-6 gap-y-7 lg:grid-cols-[1.5fr_1fr]">
        <div>
          <h2 className="text-lg font-semibold text-chalk">Portfolio</h2>
          <div className="mt-4 flex flex-wrap gap-x-10 gap-y-6">
            <Stat
              label="Deposited"
              value={<Figure value={formatAsset(connected ? worth : 0n)} unit="USDC" />}
            />
            <Stat
              label="Yield earned"
              tone="mint"
              value={<Figure value={formatAsset(connected ? earned : 0n)} unit="USDC" />}
            />
            <Stat
              label="Daily yield"
              value={<Figure value={formatAsset(connected ? daily : 0n, 4)} unit="USDC" />}
              hint={compressed ? "per simulated day" : undefined}
            />
            <Stat
              label="Net rate"
              tone="amber"
              value={formatBps(connected ? netAprBps : 0n)}
              hint={compressed ? "per simulated year" : "a year"}
            />
          </div>
        </div>

        <div className="lg:border-l lg:border-line lg:pl-7">
          <h2 className="text-lg font-semibold text-chalk">Platform</h2>
          <div className="mt-4 flex flex-wrap gap-x-10 gap-y-6">
            <Stat label="TVL" value={<Figure value={formatAsset(data.totalAssets, 0)} unit="USDC" />} />
            <Stat label="Vaults" value="1" />
            <Stat
              label="Demo speed"
              value={formatYieldPeriod(period)}
              hint={compressed ? "is one year" : undefined}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
