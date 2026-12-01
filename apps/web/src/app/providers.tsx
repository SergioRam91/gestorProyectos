'use client';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { useState } from 'react';
import { Toaster, toast } from 'sonner';
import { ApiError } from '@/lib/api';

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 },
        },
        queryCache: new QueryCache({
          onError: (e) => {
            if (e instanceof ApiError && e.status === 403) toast.error(e.message);
          },
        }),
        mutationCache: new MutationCache({
          onError: (e, _v, _c, m) => {
            if (m.meta?.silencioso) return;
            toast.error(e instanceof ApiError ? e.message : 'Ocurrió un error inesperado', {
              description:
                e instanceof ApiError && Array.isArray(e.detalles)
                  ? (e.detalles as { campo: string; mensaje: string }[]).map((d) => `${d.campo}: ${d.mensaje}`).join(' · ')
                  : undefined,
            });
          },
        }),
      }),
  );
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={client}>
        {children}
        <Toaster position="bottom-right" richColors closeButton toastOptions={{ className: 'font-sans' }} />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
