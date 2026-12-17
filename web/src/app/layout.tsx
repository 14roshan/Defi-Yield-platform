import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { SiteHeader } from "@/components/SiteHeader";

const beVietnam = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Yield Vault",
  description: "Deposit USDC, earn lending yield, withdraw at any time.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The font variable sits on <html> because the theme token that uses it resolves on :root.
    <html lang="en" className={beVietnam.variable}>
      <body className="min-h-dvh bg-night">
        <Providers>
          <SiteHeader />
          <main className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
