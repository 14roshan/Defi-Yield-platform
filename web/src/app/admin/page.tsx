"use client";

import { useState, type ReactNode } from "react";
import { useAccount } from "wagmi";
import { isAddress } from "viem";
import { ChainNotice } from "@/components/ChainNotice";
import { TxLink } from "@/components/TxLink";
import { AmountField, Button, LedgerRow, Note, Panel, PanelTitle } from "@/components/ui";
import { useDeployment } from "@/hooks/useDeployment";
import { useMounted } from "@/hooks/useMounted";
import { useTx } from "@/hooks/useTx";
import { useVaultData } from "@/hooks/useVault";
import {
  formatAsset,
  formatBps,
  formatYieldPeriod,
  parseAsset,
  shortAddress,
} from "@/lib/format";

const DAY = 86_400;
const JUMPS = [
  { label: "1 day", seconds: DAY },
  { label: "30 days", seconds: 30 * DAY },
  { label: "1 year", seconds: 365 * DAY },
];

// How much real time counts as one simulated year. Five minutes is the demo
// default: long enough to narrate, short enough to watch.
const PERIODS = [
  { label: "1 min", seconds: 60 },
  { label: "5 min", seconds: 300 },
  { label: "10 min", seconds: 600 },
  { label: "30 min", seconds: 1_800 },
  { label: "1 hour", seconds: 3_600 },
  { label: "Real year", seconds: 365 * DAY },
];

export default function AdminPage() {
  const { address, chainId } = useAccount();
  const { chainId: viewChainId, deployment, unsupported } = useDeployment();
  const data = useVaultData(deployment);
  const { send, pending, error, hash, link } = useTx(deployment, data.refetch);

  const pool = deployment?.contracts.MockLendingPool;
  const usdc = deployment?.contracts.USDCToken;
  const vault = deployment?.contracts.YieldVault;

  const mounted = useMounted();
  const isOwner =
    mounted &&
    chainId === deployment?.chainId &&
    Boolean(address && data.owner && address.toLowerCase() === data.owner.toLowerCase());
  const locked = !isOwner || pending !== null;

  return (
    <>
      <h1 className="mt-8 text-2xl font-bold tracking-tight text-chalk">Run the vault</h1>
      {data.unreachable || unsupported ? (
        <ChainNotice chainId={viewChainId} unsupported={unsupported} />
      ) : null}
      <div aria-live="polite">
        {error ? (
          <Note tone="danger">{error}</Note>
        ) : pending ? (
          <Note>{pending}</Note>
        ) : hash ? (
          <Note>
            Done.
            <TxLink href={link} />
          </Note>
        ) : !isOwner && data.owner ? (
          <Note>Settings unlock for the owner account, {shortAddress(data.owner)}.</Note>
        ) : null}
      </div>

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <Panel>
            <PanelTitle>Platform revenue</PanelTitle>
            <div className="px-5 pt-2 pb-5">
              <LedgerRow
                label="Fees collected"
                value={formatAsset(data.totalFeesCollected, 6)}
                unit="USDC"
                tone="danger"
              />
              <LedgerRow
                label="Fee waiting to be collected"
                value={formatAsset(data.pendingFee, 6)}
                unit="USDC"
                tone="danger"
              />
              <LedgerRow
                label="Profit it comes from"
                value={formatAsset(data.pendingProfit, 6)}
                unit="USDC"
                tone="primary"
              />
              <LedgerRow
                label="Held for depositors"
                value={formatAsset(data.totalAssets)}
                unit="USDC"
              />
              <Button
                className="mt-4 w-full"
                disabled={locked || !data.pendingFee}
                onClick={() => send("Harvesting", { ...vault!, functionName: "harvest" })}
              >
                Harvest
              </Button>
              <Note>
                Fees are also collected on every deposit and withdrawal. The share price already
                allows for them, so harvesting never moves it.
              </Note>
            </div>
          </Panel>

          <Panel>
            <PanelTitle>Rates and limits</PanelTitle>
            <div className="space-y-5 px-5 py-5">
              <Setting
                label="Lending rate per simulated year"
                unit="%"
                current={`Now ${formatBps(data.aprBps)} every ${formatYieldPeriod(
                  data.secondsPerYear,
                )}, up to 50%`}
                action="Set rate"
                disabled={locked}
                onSubmit={(v) =>
                  send("Setting the rate", {
                    ...pool!,
                    functionName: "setApr",
                    args: [BigInt(Math.round(Number(v) * 100))],
                  })
                }
              />
              <Setting
                label="Performance fee on profit"
                unit="%"
                current={`Now ${formatBps(data.performanceFeeBps)}, up to 30%`}
                action="Set fee"
                disabled={locked}
                onSubmit={(v) =>
                  send("Setting the fee", {
                    ...vault!,
                    functionName: "setPerformanceFee",
                    args: [BigInt(Math.round(Number(v) * 100))],
                  })
                }
              />
              <Setting
                label="Deposit cap"
                unit="USDC"
                current={
                  data.depositCap === 0n
                    ? "Now uncapped"
                    : `Now ${formatAsset(data.depositCap, 0)}. Enter 0 for no cap`
                }
                action="Set cap"
                disabled={locked}
                onSubmit={(v) =>
                  send("Setting the cap", {
                    ...vault!,
                    functionName: "setDepositCap",
                    args: [parseAsset(v)],
                  })
                }
              />
            </div>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel>
            <PanelTitle>Demo speed</PanelTitle>
            <div className="px-5 py-5">
              <p className="text-sm text-muted">
                Sets how much real time the lending pool counts as one year. At{" "}
                {formatYieldPeriod(data.secondsPerYear)}, 1,000 USDC at {formatBps(data.aprBps)}{" "}
                earns its full yearly interest in {formatYieldPeriod(data.secondsPerYear)}. Interest
                already earned is settled first, so changing this never rewrites the past.
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {PERIODS.map((option) => {
                  const active = data.secondsPerYear === BigInt(option.seconds);
                  return (
                    <Button
                      key={option.label}
                      tone={active ? "primary" : "quiet"}
                      aria-pressed={active}
                      disabled={locked}
                      onClick={() =>
                        send(`Setting a ${option.label} year`, {
                          ...pool!,
                          functionName: "setYieldPeriod",
                          args: [BigInt(option.seconds)],
                        })
                      }
                    >
                      {option.label}
                    </Button>
                  );
                })}
              </div>
              <div className="mt-5 border-t border-line pt-2">
                <LedgerRow
                  label="Owed to the vault"
                  value={formatAsset(data.poolSupplied, 6)}
                  unit="USDC"
                />
                <LedgerRow
                  label="Pool reserve"
                  hint="interest is paid from here"
                  value={formatAsset(data.poolLiquidity)}
                  unit="USDC"
                />
                {data.reserveShortfall ? (
                  <LedgerRow
                    label="Short of what it owes"
                    value={formatAsset(data.reserveShortfall)}
                    unit="USDC"
                    tone="danger"
                  />
                ) : null}
              </div>
              {data.reserveShortfall ? (
                <>
                  <Note tone="danger">
                    The pool owes more than it holds. Top it up before anyone withdraws.
                  </Note>
                  <Button
                    className="mt-3 w-full"
                    disabled={locked}
                    onClick={() =>
                      send("Topping up the reserve", {
                        ...usdc!,
                        functionName: "mint",
                        args: [pool!.address, parseAsset("1000000")],
                      })
                    }
                  >
                    Top up 1,000,000 test USDC
                  </Button>
                </>
              ) : null}
            </div>
          </Panel>

          <Panel>
            <PanelTitle>Move time forward</PanelTitle>
            <div className="px-5 py-5">
              <p className="text-sm text-muted">
                Optional. Yield already accrues on its own from the clock above; this jumps the
                pool&apos;s own calendar ahead for a longer stretch in one go. It works the same on
                a testnet as it does locally.
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {JUMPS.map((jump) => (
                  <Button
                    key={jump.label}
                    tone="quiet"
                    disabled={locked}
                    onClick={() =>
                      send(`Advancing ${jump.label}`, {
                        ...pool!,
                        functionName: "advanceTime",
                        args: [BigInt(jump.seconds)],
                      })
                    }
                  >
                    {jump.label}
                  </Button>
                ))}
              </div>
            </div>
          </Panel>

          <MintPanel
            disabled={locked}
            onMint={(to, amount) =>
              send("Sending test USDC", {
                ...usdc!,
                functionName: "mint",
                args: [to, parseAsset(amount)],
              })
            }
          />

          <Panel>
            <PanelTitle>Safety</PanelTitle>
            <div className="px-5 py-5">
              <p className="text-sm text-muted">
                {data.paused
                  ? "Deposits are paused. Withdrawals still work."
                  : "Pausing stops deposits only. Emergency exit also pulls all funds back from the lending pool."}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button
                  tone="quiet"
                  disabled={locked}
                  onClick={() =>
                    send(data.paused ? "Resuming deposits" : "Pausing deposits", {
                      ...vault!,
                      functionName: data.paused ? "unpause" : "pause",
                    })
                  }
                >
                  {data.paused ? "Resume deposits" : "Pause deposits"}
                </Button>
                <Button
                  tone="danger"
                  disabled={locked}
                  onClick={() => send("Pulling funds back", { ...vault!, functionName: "emergencyExit" })}
                >
                  Emergency exit
                </Button>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

function Setting({
  label,
  unit,
  current,
  action,
  disabled,
  onSubmit,
}: {
  label: string;
  unit: string;
  current: ReactNode;
  action: string;
  disabled: boolean;
  onSubmit: (value: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSubmit(value)) setValue("");
      }}
    >
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <AmountField
            label={label}
            unit={unit}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <Button type="submit" tone="quiet" className="w-24" disabled={disabled || value === ""}>
          {action}
        </Button>
      </div>
      <p className="mt-1.5 text-xs text-muted">{current}</p>
    </form>
  );
}

function MintPanel({
  disabled,
  onMint,
}: {
  disabled: boolean;
  onMint: (to: `0x${string}`, amount: string) => Promise<boolean>;
}) {
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("10000");
  const valid = isAddress(to);

  return (
    <Panel>
      <PanelTitle>Send test USDC</PanelTitle>
      <form
        className="space-y-4 px-5 py-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (valid && (await onMint(to, amount))) setTo("");
        }}
      >
        <div>
          <label htmlFor="mint-to" className="mb-1.5 block text-sm text-muted">
            Wallet address
          </label>
          <input
            id="mint-to"
            value={to}
            onChange={(e) => setTo(e.target.value.trim())}
            placeholder="0x"
            spellCheck={false}
            autoComplete="off"
            className="figures w-full rounded-panel border border-line bg-night px-3 py-2.5 text-sm outline-none focus:border-mint"
          />
          {to && !valid ? <Note tone="danger">That is not a valid address.</Note> : null}
        </div>
        <AmountField
          label="Amount"
          unit="USDC"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <Button
          type="submit"
          tone="quiet"
          className="w-full"
          disabled={disabled || !valid || !Number(amount)}
        >
          Send test USDC
        </Button>
      </form>
    </Panel>
  );
}
