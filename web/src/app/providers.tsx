"use client";

import { useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { config } from "@/lib/wagmi";
import { ViewChainContext } from "@/hooks/useDeployment";
import { DEFAULT_CHAIN_ID } from "@/lib/contracts";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 2_000 } } }),
  );
  const [viewChainId, setViewChainId] = useState(DEFAULT_CHAIN_ID);

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <ViewChainContext.Provider value={{ viewChainId, setViewChainId }}>
          {children}
        </ViewChainContext.Provider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
