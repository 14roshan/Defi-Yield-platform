"use client";

import { useState } from "react";
import { useWriteContract, usePublicClient } from "wagmi";
import type { Deployment } from "@/lib/contracts";
import { explorerUrl } from "@/lib/contracts";

type Call = {
  address: `0x${string}`;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};

/**
 * Sends a transaction, waits for it to land, and reports plainly what happened.
 * A wallet rejection is not a failure worth shouting about, so it reads as such.
 */
export function useTx(deployment: Deployment | undefined, onDone?: () => void) {
  const { writeContractAsync } = useWriteContract();
  const publicClient = usePublicClient({ chainId: deployment?.chainId });
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hash, setHash] = useState<`0x${string}` | null>(null);

  async function send(label: string, call: Call) {
    setError(null);
    setHash(null);
    setPending(label);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sent = await writeContractAsync({ ...call, chainId: deployment?.chainId } as any);
      setHash(sent);
      const receipt = await publicClient?.waitForTransactionReceipt({ hash: sent });
      if (receipt?.status === "reverted") throw new Error("The transaction reverted on chain.");
      onDone?.();
      return true;
    } catch (err) {
      setError(readableError(err));
      return false;
    } finally {
      setPending(null);
    }
  }

  return {
    send,
    pending,
    error,
    hash,
    link: hash ? explorerUrl(deployment, "tx", hash) : null,
    clearError: () => setError(null),
  };
}

function readableError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/User rejected|denied transaction/i.test(message)) return "Transaction cancelled in wallet.";
  if (/ERC4626ExceededMaxDeposit/.test(message)) return "That is over the vault's deposit cap.";
  if (/ERC4626ExceededMaxWithdraw/.test(message)) return "That is more than your position holds.";
  if (/InsufficientLiquidity/.test(message)) return "The strategy cannot release that much right now.";
  if (/OwnableUnauthorizedAccount/.test(message))
    return "Only the vault owner can do that. Switch to the admin account.";
  if (/ERC20InsufficientBalance/.test(message)) return "Not enough USDC in your wallet.";
  if (/EnforcedPause/.test(message)) return "Deposits are paused.";
  if (/TimeJumpTooLarge/.test(message)) return "The clock can move by at most a year at a time.";
  if (/YieldPeriodOutOfRange/.test(message))
    return "A simulated year must be between a minute and a real year.";
  if (/AprTooHigh/.test(message)) return "The lending rate cannot go above 50%.";
  if (/FeeTooHigh/.test(message)) return "The performance fee cannot go above 30%.";
  if (/insufficient funds/i.test(message)) return "Not enough ETH in your wallet for gas.";
  // viem's full dump is too long to show, so take the first line.
  return message.split("\n")[0].slice(0, 160);
}
