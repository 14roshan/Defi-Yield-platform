"use client";

import { useState, type ReactNode } from "react";
import { useAccount, useSwitchChain } from "wagmi";
import { Tag } from "./ui";
import { useDeployment } from "@/hooks/useDeployment";
import type { VaultData } from "@/hooks/useVault";
import { chainName, DEPLOYED_CHAINS, type ChainId } from "@/lib/contracts";
import { formatAsset, formatBps, formatYieldPeriod } from "@/lib/format";

const COLUMNS = ["Wallet", "Deposited", "APY", "Daily", "TVL", "Status"];

/**
 * The vault list. One vault, so the row doubles as the way in: opening it
 * reveals the position and the deposit form underneath.
 */
export function VaultTable({
  data,
  connected,
  open,
  onToggle,
  children,
}: {
  data: VaultData;
  connected: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const [mine, setMine] = useState(false);
  const held = (data.positionValue ?? 0n) > 0n;
  const hidden = mine && !held;

  const feeBps = data.performanceFeeBps ?? 0n;
  const grossBps = data.aprBps;
  const netBps = grossBps === undefined ? undefined : grossBps - (grossBps * feeBps) / 10_000n;
  const dailyPct = netBps === undefined ? undefined : Number(netBps) / 100 / 365;
  const period = data.secondsPerYear;
  const compressed = period !== undefined && period < 365n * 86_400n;

  return (
    <section className="mt-5">
      <div className="flex flex-wrap items-center gap-3">
        <ChainChips />
        <div className="flex rounded-panel border border-line bg-card p-1 text-sm font-medium">
          {[
            { label: "All vaults", value: false },
            { label: "My vault", value: true },
          ].map((tab) => (
            <button
              key={tab.label}
              type="button"
              aria-pressed={mine === tab.value}
              onClick={() => setMine(tab.value)}
              className={`rounded px-3.5 py-1.5 ${
                mine === tab.value ? "bg-mint text-night" : "text-muted hover:text-chalk"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 overflow-hidden rounded-panel border border-line bg-card">
        <div className="hidden grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,1fr))] gap-4 border-b border-line px-5 py-3 md:grid">
          <span className="eyebrow">Vault</span>
          {COLUMNS.map((column) => (
            <span key={column} className="eyebrow text-right">
              {column}
            </span>
          ))}
        </div>

        {hidden ? (
          <p className="px-5 py-10 text-center text-sm text-muted">
            You have nothing in this vault yet. Switch to All vaults to deposit.
          </p>
        ) : (
          <>
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={open}
              className="grid w-full grid-cols-2 gap-x-4 gap-y-4 px-5 py-5 text-left transition-colors hover:bg-card-2 md:grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,1fr))] md:items-center md:gap-4"
            >
              <div className="col-span-2 flex items-center gap-3 md:col-span-1">
                <Coin />
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold text-chalk">
                    USDC Yield Vault
                  </span>
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    <Tag>Lending</Tag>
                    <Tag>ERC-4626</Tag>
                    {compressed ? <Tag tone="amber">{formatYieldPeriod(period)} year</Tag> : null}
                  </span>
                </span>
              </div>

              <Cell label="Wallet" value={formatAsset(connected ? data.walletBalance : 0n)} />
              <Cell label="Deposited" value={formatAsset(connected ? data.positionValue : 0n)} />
              <Cell
                label="APY"
                value={formatBps(netBps)}
                tone="amber"
                under={
                  <>
                    <s>{formatBps(grossBps)}</s> before fee
                  </>
                }
              />
              <Cell
                label="Daily"
                value={
                  dailyPct === undefined
                    ? "—"
                    : `${dailyPct.toLocaleString("en-US", { maximumFractionDigits: 4 })}%`
                }
              />
              <Cell label="TVL" value={formatAsset(data.totalAssets, 0)} />
              <div className="text-right">
                <span className="eyebrow block md:hidden">Status</span>
                <span className="mt-1 inline-flex items-center justify-end gap-1.5 text-sm font-medium md:mt-0">
                  <span
                    className={`size-2 rounded-full ${data.paused ? "bg-coral" : "bg-mint"}`}
                    aria-hidden
                  />
                  {data.paused ? "Paused" : "Live"}
                </span>
              </div>
            </button>

            {open ? <div className="border-t border-line bg-night/40 p-5">{children}</div> : null}
          </>
        )}
      </div>
    </section>
  );
}

/** One metric in the row. The label only appears where the header cannot. */
function Cell({
  label,
  value,
  under,
  tone,
}: {
  label: string;
  value: string;
  under?: ReactNode;
  tone?: "amber";
}) {
  return (
    <div className="text-right">
      <span className="eyebrow block md:hidden">{label}</span>
      <span
        className={`figures mt-1 block text-sm font-semibold md:mt-0 md:text-base ${
          tone === "amber" ? "text-amber" : "text-chalk"
        }`}
      >
        {value}
      </span>
      {under ? <span className="figures mt-0.5 block text-xs text-dim">{under}</span> : null}
    </div>
  );
}

/** Square network buttons, the way a multi-chain vault list filters. */
function ChainChips() {
  const { isConnected } = useAccount();
  const { switchChain } = useSwitchChain();
  const { chainId, setViewChainId } = useDeployment();

  return (
    <div className="flex gap-2">
      {DEPLOYED_CHAINS.map((id) => {
        const active = chainId === id;
        return (
          <button
            key={id}
            type="button"
            title={chainName(id)}
            aria-pressed={active}
            onClick={() => (isConnected ? switchChain({ chainId: id }) : setViewChainId(id))}
            className={`grid size-11 place-items-center rounded-panel border transition-colors ${
              active
                ? "border-mint bg-mint/15 text-mint"
                : "border-line bg-card text-dim hover:border-muted hover:text-muted"
            }`}
          >
            <span className="sr-only">{chainName(id)}</span>
            <ChainGlyph chainId={id} />
          </button>
        );
      })}
    </div>
  );
}

function ChainGlyph({ chainId }: { chainId: ChainId }) {
  if (chainId === 11155111) {
    // Ethereum's diamond, since Sepolia is an Ethereum testnet.
    return (
      <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden>
        <path d="M10 1.5 4.6 10.2 10 13.4l5.4-3.2L10 1.5Z" />
        <path d="m10 14.7-5.4-3.2L10 18.5l5.4-7-5.4 3.2Z" opacity=".6" />
      </svg>
    );
  }
  // A prompt, for the chain running on this machine.
  return (
    <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" aria-hidden>
      <path d="m5 6 4 4-4 4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11 14h5" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** The asset the vault takes in. */
function Coin() {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#2775CA] text-sm font-bold text-white">
      $
    </span>
  );
}
