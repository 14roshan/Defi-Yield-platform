import type { Metadata } from "next";
import { Instrument_Sans, Azeret_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { SiteHeader } from "@/components/SiteHeader";

const instrumentSans = Instrument_Sans({
  variable: "--font-instrument-sans",
  subsets: ["latin"],
  display: "swap",
});

const azeretMono = Azeret_Mono({
  variable: "--font-azeret-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Yield Vault",
  description: "Deposit USDC, earn lending yield, withdraw at any time.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Font variables sit on <html> because the theme tokens that use them resolve on :root.
    <html lang="en" className={`${instrumentSans.variable} ${azeretMono.variable}`}>
      <body className="min-h-dvh bg-paper">
        <Providers>
          <SiteHeader />
          <main className="mx-auto w-full max-w-5xl px-5 pb-24 sm:px-8">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
