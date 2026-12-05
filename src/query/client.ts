// The game's one QueryClient: every file and API call the game loads goes
// through it (see queries.ts), so each is fetched once, shared by whoever
// needs it, retried when it fails and dropped from memory when nothing has
// used it for a while.
//
// Game code that runs outside React (the tile streamer, the audio, the
// ticket gates) uses this same client directly: fetchQuery / getQueryData
// / setQueryData, and runMutation below.
import { MutationObserver, QueryClient, onlineManager, type MutationOptions } from '@tanstack/react-query'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client'
import { store } from '../game/store'
import { retry } from './http'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Generated data only changes when it's rebuilt and pushed; a visit
      // keeps what it loaded. Queries that change (live trains, weather,
      // the card) say how fresh they need to be.
      staleTime: Infinity,
      // A game isn't a dashboard: switching tabs doesn't refetch.
      refetchOnWindowFocus: false,
      retry,
      retryDelay: (n) => Math.min(1000 * 2 ** n, 15_000),
      // Big JSON (dictionary, people) gains nothing from being diffed with
      // the copy before; small API answers turn it back on.
      structuralSharing: false,
    },
    mutations: {
      // Saves wait while offline and go when the browser's back online.
      networkMode: 'online',
    },
  },
})

/**
 * Runs a mutation from code outside React, the way useMutation would: it
 * shows up in the devtools, pauses offline and retries as its options say.
 */
export function runMutation<TData, TVars, TError = Error, TContext = unknown>(
  options: MutationOptions<TData, TError, TVars, TContext>,
  vars: TVars,
): Promise<TData> {
  return new MutationObserver<TData, TError, TVars, TContext>(queryClient, options).mutate(vars)
}

export const isOnline = () => onlineManager.isOnline()

// ---- Kept between visits ----
// Queries marked `meta: { persist: true }` (small and slow to change: the
// weather, the AI model list, sound credits) are saved to IndexedDB, so the
// next visit starts with them. Big data stays in the browser's HTTP cache.

const saved = store<string>('query-cache')

export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister: createAsyncStoragePersister({
    storage: {
      getItem: async (k) => (await saved.get(k)) ?? null,
      setItem: (k, v) => saved.set(k, v),
      removeItem: (k) => saved.delete(k),
    },
    key: 'nakanaka',
    throttleTime: 2000,
  }),
  maxAge: 24 * 3600_000,
  // Bump when a persisted query's data changes shape.
  buster: '1',
  dehydrateOptions: {
    shouldDehydrateQuery: (q) => q.meta?.persist === true && q.state.status === 'success',
    shouldDehydrateMutation: () => false,
  },
}

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: { persist?: boolean }
  }
}
