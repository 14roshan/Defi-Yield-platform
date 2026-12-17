"use client";

import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";

/** Bordered ground panel. No shadows: the rule does the separating. */
export function Panel({
  children,
  className = "",
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "aside";
}) {
  return (
    <Tag className={`rounded-panel border border-rule bg-panel ${className}`}>{children}</Tag>
  );
}

export function PanelTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="border-b border-rule-soft px-5 py-3 text-sm font-medium text-ink-soft">
      {children}
    </h2>
  );
}

type Tone = "engrave" | "seal" | "quiet";

const toneClasses: Record<Tone, string> = {
  engrave:
    "bg-engrave text-panel hover:bg-engrave-deep disabled:bg-rule disabled:text-ink-soft",
  seal: "bg-seal text-panel hover:brightness-90 disabled:bg-rule disabled:text-ink-soft",
  quiet:
    "border border-rule bg-panel text-ink hover:border-ink-soft disabled:text-ink-soft disabled:hover:border-rule",
};

export function Button({
  tone = "engrave",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button
      {...props}
      className={`rounded-panel px-4 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed ${toneClasses[tone]} ${className}`}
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
      <div className="mb-1.5 flex items-baseline justify-between text-sm text-ink-soft">
        <label htmlFor={id}>{label}</label>
        {maxLabel ? (
          <button
            type="button"
            onClick={onMax}
            className="figures text-xs text-engrave underline decoration-rule underline-offset-2 hover:decoration-engrave"
          >
            {maxLabel}
          </button>
        ) : null}
      </div>
      <div className="flex items-center rounded-panel border border-rule bg-paper has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-engrave focus-within:border-engrave">
        <input
          {...props}
          id={id}
          type="number"
          min="0"
          step="any"
          inputMode="decimal"
          className="figures w-full min-w-0 bg-transparent px-3 py-2.5 text-base text-ink outline-none placeholder:text-ink-soft/60"
        />
        <span className="whitespace-nowrap px-3 text-sm text-ink-soft">{unit}</span>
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
  tone?: "engrave" | "seal";
  hint?: string;
}) {
  const valueColor =
    tone === "engrave" ? "text-engrave" : tone === "seal" ? "text-seal" : "text-ink";
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule-soft py-2.5 last:border-b-0">
      <span className="text-sm text-ink-soft">
        {label}
        {hint ? <span className="block text-xs">{hint}</span> : null}
      </span>
      <span className={`figures whitespace-nowrap text-sm ${valueColor}`}>
        {value}
        {unit ? <span className="ml-1 text-ink-soft">{unit}</span> : null}
      </span>
    </div>
  );
}

/** Status line under an action. Says what happened, in the action's own words. */
export function Note({ children, tone = "soft" }: { children: ReactNode; tone?: "soft" | "seal" }) {
  if (!children) return null;
  return (
    <p className={`mt-3 text-sm ${tone === "seal" ? "text-seal" : "text-ink-soft"}`}>{children}</p>
  );
}
