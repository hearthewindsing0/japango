// Puts the game's QueryClient (client.ts) under the app, with the small
// queries kept between visits, and the TanStack devtools in `bun run dev`
// (the flower button, bottom right; ?devtools=0 hides it).
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { lazy, Suspense, type ReactNode } from 'react'
import { persistOptions, queryClient } from './client'

const Devtools =
  import.meta.env.DEV && new URLSearchParams(location.search).get('devtools') !== '0'
    ? lazy(() => import('@tanstack/react-query-devtools').then((m) => ({ default: m.ReactQueryDevtools })))
    : null

export function DataProvider({ children }: { children: ReactNode }) {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      // Saves that waited offline last visit: none are kept (bonds have their
      // own queue), but resume any that are paused right now.
      onSuccess={() => void queryClient.resumePausedMutations()}
    >
      {children}
      {Devtools && (
        <Suspense>
          <Devtools buttonPosition="bottom-right" />
        </Suspense>
      )}
    </PersistQueryClientProvider>
  )
}
