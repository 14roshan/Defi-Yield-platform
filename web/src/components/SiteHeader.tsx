"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectWallet } from "./ConnectWallet";
import { NetworkPicker } from "./NetworkPicker";

const links = [
  { href: "/", label: "Vault" },
  { href: "/admin", label: "Admin" },
];

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:gap-x-6 sm:px-8">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="whitespace-nowrap text-base font-semibold tracking-tight">
            Yield Vault
          </span>
          <span className="figures hidden text-xs text-ink-soft sm:inline">USDC</span>
        </Link>

        <nav className="flex items-center gap-4 text-sm sm:gap-5">
          {links.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "border-b-2 border-engrave pb-0.5 text-ink"
                    : "border-b-2 border-transparent pb-0.5 text-ink-soft hover:text-ink"
                }
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <NetworkPicker />
          <ConnectWallet />
        </div>
      </div>
    </header>
  );
}
