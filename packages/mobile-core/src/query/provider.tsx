import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

export function MobileQueryProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: 2, staleTime: 30_000, refetchOnReconnect: true } },
  }));
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
