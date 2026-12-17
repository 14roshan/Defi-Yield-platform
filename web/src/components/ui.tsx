"use client";

import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";

/** Raised card on the night ground. The border does the separating, not a shadow. */
export function Panel({
  children,
  className = "",
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "aside";
}) {
  return <Tag className={`rounded-panel border border-line bg-card ${className}`}>{children}</Tag>;
}

export function PanelTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="border-b border-line px-5 py-3.5 text-sm font-semibold text-chalk">
      {children}
    </h2>
  );
}

type Tone = "primary" | "danger" | "quiet";

const toneClasses: Record<Tone, string> = {
  primary:
    "bg-mint text-night hover:bg-mint-deep disabled:bg-card-3 disabled:text-dim",
  danger:
    "bg-coral text-night hover:brightness-110 disabled:bg-card-3 disabled:text-dim",
  quiet:
    "border border-line bg-card-2 text-chalk hover:border-muted hover:bg-card-3 disabled:text-dim disabled:hover:border-line disabled:hover:bg-card-2",
};

export function Button({
  tone = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button
      {...props}
      className={`rounded-panel px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${toneClasses[tone]} ${className}`}
    />
  );
}

/** Amount entry with a unit and a fill-the-maximum shortcut. */
export function AmountField({
  label,
  unit,
  onMax,
  maxLabel,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  unit: string;
  onMax?: () => void;
  maxLabel?: string;
}) {
  const id = useId();
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm text-muted">
        <label htmlFor={id}>{label}</label>
        {maxLabel ? (
          <button
            type="button"
            onClick={onMax}
            className="figures text-xs font-semibold text-mint hover:text-chalk"
          >
            {maxLabel}
          </button>
        ) : null}
      </div>
      <div className="flex items-center rounded-panel border border-line bg-night focus-within:border-mint has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-mint">
        <input
          {...props}
          id={id}
          type="number"
          min="0"
          step="any"
          inputMode="decimal"
          className="figures w-full min-w-0 bg-transparent px-3 py-2.5 text-base text-chalk outline-none placeholder:text-dim"
        />
        <span className="whitespace-nowrap px-3 text-sm text-muted">{unit}</span>
      </div>
    </div>
  );
}

/** One line of a ledger: name on the left, figure right-aligned. */
export function LedgerRow({
  label,
  value,
  unit,
  tone,
  hint,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  tone?: "primary" | "danger";
  hint?: string;
}) {
  const valueColor =
    tone === "primary" ? "text-mint" : tone === "danger" ? "text-coral" : "text-chalk";
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line-soft py-2.5 last:border-b-0">
      <span className="text-sm text-muted">
        {label}
        {hint ? <span className="block text-xs text-dim">{hint}</span> : null}
      </span>
      <span className={`figures whitespace-nowrap text-sm font-medium ${valueColor}`}>
        {value}
        {unit ? <span className="ml-1 font-normal text-dim">{unit}</span> : null}
      </span>
    </div>
  );
}

/** Status line under an action. Says what happened, in the action's own words. */
export function Note({ children, tone = "soft" }: { children: ReactNode; tone?: "soft" | "danger" }) {
  if (!children) return null;
  return (
    <p className={`mt-3 text-sm ${tone === "danger" ? "text-coral" : "text-muted"}`}>{children}</p>
  );
}

/** Small rounded label: the vault's strategy, its network, what it holds. */
export function Tag({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "mint" | "amber";
}) {
  const tones = {
    neutral: "bg-card-3 text-muted",
    mint: "bg-mint/15 text-mint",
    amber: "bg-amber/15 text-amber",
  };
  return (
    <span
      className={`rounded px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/** A stat in the strip across the top: small label, large figure. */
export function Stat({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: ReactNode;
  tone?: "mint" | "amber";
  hint?: string;
}) {
  const color = tone === "mint" ? "text-mint" : tone === "amber" ? "text-amber" : "text-chalk";
  return (
    <div className="min-w-0">
      <p className="eyebrow">{label}</p>
      <p className={`figures mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl ${color}`}>
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-dim">{hint}</p> : null}
    </div>
  );
}
