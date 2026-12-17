"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectWallet } from "./ConnectWallet";
import { NetworkPicker } from "./NetworkPicker";
import { useDeployment } from "@/hooks/useDeployment";
import { useVaultData } from "@/hooks/useVault";
import { formatSharePrice } from "@/lib/format";

const links = [
  { href: "/", label: "Vaults" },
  { href: "/admin", label: "Admin" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { deployment } = useDeployment();
  // Same reads as the page, so react-query serves this from one cached batch.
  const { sharePrice } = useVaultData(deployment);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-card/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3.5 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <Mark />
          <span className="whitespace-nowrap text-lg font-bold tracking-tight">Yield Vault</span>
        </Link>

        <nav className="flex items-center gap-5 text-sm font-medium">
          {links.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={active ? "text-chalk" : "text-muted hover:text-chalk"}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2.5">
          <span
            title="What one yUSDC share is worth"
            className="figures hidden items-center gap-1.5 rounded-panel bg-card-2 px-3 py-2 text-sm font-medium text-chalk sm:flex"
          >
            <span className="size-2 rounded-full bg-mint" aria-hidden />
            yUSDC {formatSharePrice(sharePrice)}
          </span>
          <NetworkPicker />
          <ConnectWallet />
        </div>
      </div>
    </header>
  );
}

/** A share growing: the bar steps up inside the vault's rounded square. */
function Mark() {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-panel bg-mint">
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden>
        <path
          d="M4 14.5V11m4 3.5V7.5m4 7V9.5m4 5V4.5"
          stroke="#0b0d1a"
          strokeWidth="2.2"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    </span>
  );
}
