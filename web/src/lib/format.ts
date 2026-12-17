import { formatUnits, parseUnits } from "viem";
import { ASSET_DECIMALS, SHARE_DECIMALS } from "./contracts";

/** Format a token amount for display, with thousands separators. */
export function formatAmount(
  value: bigint | undefined,
  decimals = ASSET_DECIMALS,
  fractionDigits = 2,
): string {
  if (value === undefined) return "—";
  return Number(formatUnits(value, decimals)).toLocaleString("en-US", {
    // Fixed width, so a ticking figure never changes length.
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

export const formatAsset = (v: bigint | undefined, digits = 2) =>
  formatAmount(v, ASSET_DECIMALS, digits);

export const formatShares = (v: bigint | undefined, digits = 4) =>
  formatAmount(v, SHARE_DECIMALS, digits);

/** Share price is quoted in asset units; show more precision so growth is visible. */
export const formatSharePrice = (v: bigint | undefined) => formatAmount(v, ASSET_DECIMALS, 6);

export const parseAsset = (input: string) => parseUnits(input || "0", ASSET_DECIMALS);

/** Basis points as a percentage, e.g. 800n -> "8%". */
export function formatBps(bps: bigint | undefined, digits = 2): string {
  if (bps === undefined) return "—";
  const pct = Number(bps) / 100;
  return `${pct.toLocaleString("en-US", { maximumFractionDigits: digits })}%`;
}

/**
 * The pool compresses a year into a handful of real seconds so yield is visible
 * during a demo. This spells that length out in words.
 */
export function formatYieldPeriod(seconds: bigint | undefined): string {
  if (seconds === undefined) return "—";
  const s = Number(seconds);
  if (s % 86_400 === 0) {
    const days = s / 86_400;
    return days === 1 ? "1 day" : `${days.toLocaleString("en-US")} days`;
  }
  if (s % 3_600 === 0) {
    const hours = s / 3_600;
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  if (s % 60 === 0) {
    const minutes = s / 60;
    return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  }
  return `${s.toLocaleString("en-US")} seconds`;
}

export const shortAddress = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
