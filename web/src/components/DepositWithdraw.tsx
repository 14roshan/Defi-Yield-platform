"use client";

import { useState } from "react";
import { useAccount } from "wagmi";
import { AmountField, Button, Note, Panel } from "./ui";
import { useTx } from "@/hooks/useTx";
import type { VaultData } from "@/hooks/useVault";
import { ASSET_DECIMALS, type Deployment } from "@/lib/contracts";
import { formatAsset, parseAsset } from "@/lib/format";
import { TxLink } from "./TxLink";
import { formatUnits } from "viem";

type Mode = "deposit" | "withdraw";

export function DepositWithdraw({
  data,
  deployment,
}: {
  data: VaultData;
  deployment: Deployment | undefined;
}) {
  const { address, chainId } = useAccount();
  const [mode, setMode] = useState<Mode>("deposit");
  const [input, setInput] = useState("");
  const [isMax, setIsMax] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const { send, pending, error, link, clearError } = useTx(deployment, data.refetch);

  const usdc = deployment?.contracts.USDCToken;
  const vault = deployment?.contracts.YieldVault;

  const amount = safeParse(input);
  const wallet = data.walletBalance ?? 0n;
  const cap = data.maxDeposit ?? 0n;
  const depositLimit = wallet < cap ? wallet : cap;
  const position = data.positionValue ?? 0n;
  const limit = mode === "deposit" ? depositLimit : position;
  const needsApproval = mode === "deposit" && (data.allowance ?? 0n) < amount;

  const ready = Boolean(address) && Boolean(deployment) && chainId === deployment?.chainId;
  const problem = !ready
    ? null
    : mode === "deposit" && data.paused
      ? "Deposits are paused."
      : amount > limit && !isMax
        ? mode === "withdraw"
          ? "That is more than your position holds."
          : amount > wallet
            ? "Not enough USDC in your wallet."
            : "That is over the vault's deposit cap."
        : null;

  function choose(next: Mode) {
    setMode(next);
    setInput("");
    setIsMax(false);
    setDone(null);
    clearError();
  }

  async function submit() {
    if (!address || !usdc || !vault) return;
    setDone(null);
    const shown = formatAsset(amount);

    if (mode === "deposit") {
      if (needsApproval) {
        const approved = await send("Approving USDC", {
          ...usdc,
          functionName: "approve",
          args: [vault.address, amount],
        });
        if (!approved) return;
      }
      const ok = await send("Depositing", {
        ...vault,
        functionName: "deposit",
        args: [amount, address],
      });
      if (!ok) return;
      setDone(`Deposited ${shown} USDC.`);
    } else {
      // Interest lands every second, so "everything" has to be said in shares;
      // an asset amount would be stale by the time it is mined and leave dust.
      const ok =
        isMax && data.shares
          ? await send("Withdrawing", {
              ...vault,
              functionName: "redeem",
              args: [data.shares, address, address],
            })
          : await send("Withdrawing", {
              ...vault,
              functionName: "withdraw",
              args: [amount, address, address],
            });
      if (!ok) return;
      setDone(isMax ? "Withdrew your full position." : `Withdrew ${shown} USDC.`);
    }
    setInput("");
    setIsMax(false);
  }

  const action =
    mode === "withdraw" ? "Withdraw" : needsApproval ? "Approve and deposit" : "Deposit";

  return (
    <Panel className="flex flex-col">
      <div className="grid grid-cols-2 border-b border-rule" role="group" aria-label="Action">
        {(["deposit", "withdraw"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => choose(m)}
            disabled={pending !== null}
            className={`border-b-2 px-5 py-3 text-sm font-medium ${
              mode === m
                ? "border-engrave text-ink"
                : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            {m === "deposit" ? "Deposit" : "Withdraw"}
          </button>
        ))}
      </div>

      <form
        className="px-5 py-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <AmountField
          label="Amount"
          unit="USDC"
          placeholder="0.00"
          value={input}
          disabled={pending !== null}
          onChange={(e) => {
            setInput(e.target.value);
            setIsMax(false);
            setDone(null);
            clearError();
          }}
          maxLabel={ready ? `Use all ${formatAsset(limit)}` : undefined}
          onMax={() => {
            setInput(formatUnits(limit, ASSET_DECIMALS));
            setIsMax(true);
          }}
        />

        <Button
          type="submit"
          className="mt-4 w-full"
          disabled={!ready || amount === 0n || problem !== null || pending !== null}
        >
          {pending ?? action}
        </Button>

        <div aria-live="polite">
          {error ?? problem ? (
            <Note tone="seal">{error ?? problem}</Note>
          ) : done ? (
            <Note>
              {done}
              <TxLink href={link} />
            </Note>
          ) : !ready ? (
            <Note>Connect a wallet on this network to deposit.</Note>
          ) : (
            <Note>
              {mode === "deposit"
                ? "Test USDC only. Yield builds into the share price, so there is nothing to claim."
                : "You receive your deposit plus the yield it has earned."}
            </Note>
          )}
        </div>
      </form>
    </Panel>
  );
}

function safeParse(input: string): bigint {
  try {
    const value = parseAsset(input);
    return value > 0n ? value : 0n;
  } catch {
    return 0n;
  }
}
