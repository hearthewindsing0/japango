// Saves found places and stamps to the game's API (Cloudflare D1), so they
// survive a cleared browser. The browser keeps its own copy too and stays
// the source of truth while offline; the two are merged (progress only
// grows). Players start as guests: a random id kept in this browser. Once
// they save into an account (account.ts), the id is the account's player,
// and only their signed-in session can use it.
import { mutationOptions, queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { queryClient } from '../query/client'
import { getJson, sendJson } from '../query/http'
import { keptIn, type Field } from '../state/local'
import { usePlayer } from '../state/player'

/** This browser's player, following a switch to the account's. */
const usePlayerId = () => usePlayer((s) => s.id)

// ---- This browser's copy ----

interface Progress {
  /** Places found. */
  found: Set<string>
  /** Stamps collected. */
  stamps: Set<string>
}

const ids = (key: string): Field<Set<string>> => ({
  key,
  read: (r) => {
    try {
      const v = JSON.parse(r)
      return Array.isArray(v) ? new Set(v.filter((x) => typeof x === 'string')) : undefined
    } catch {
      return undefined
    }
  },
  write: (v) => JSON.stringify([...v]),
})

/** Places found and stamps collected, kept in this browser. */
export const useProgress = create<Progress>()(
  persist(() => ({ found: new Set<string>(), stamps: new Set<string>() }), keptIn<Progress>({ found: ids('japango.found'), stamps: ids('japango.stamps') })),
)

/** Walked up to a discovery. True when it's a new stamp. */
export function discover(id: string, stamp: boolean) {
  const { found, stamps } = useProgress.getState()
  const newStamp = stamp && !stamps.has(id)
  if (!found.has(id) || newStamp)
    useProgress.setState({ found: found.has(id) ? found : new Set(found).add(id), stamps: newStamp ? new Set(stamps).add(id) : stamps })
  return newStamp
}

/** Progress only grows: the server's copy adds to this one. */
function mergeSaved(saved: Saved) {
  const { found, stamps } = useProgress.getState()
  useProgress.setState({ found: new Set([...found, ...(saved.found ?? [])]), stamps: new Set([...stamps, ...(saved.stamps ?? [])]) })
}

export interface Saved {
  found: string[]
  stamps: string[]
}

/** What the server has for this player. */
export const progressQuery = (player: string) =>
  queryOptions({
    queryKey: ['progress', player],
    queryFn: ({ signal }) => getJson<Saved>(`/api/progress?player=${player}`, { signal }),
    // No API here (local dev) or offline: the browser copy is enough.
    retry: 1,
  })

/** Saves progress; the server keeps the union. One save at a time, and
 *  saves made offline go up once the browser is back online. */
const saveProgress = (player: string) =>
  mutationOptions({
    mutationKey: ['progress', player, 'save'],
    scope: { id: `progress:${player}` },
    mutationFn: (p: Saved) => sendJson<Saved>('/api/progress', { player, ...p }, 'PUT'),
    retry: 2,
    onSuccess: (saved) => queryClient.setQueryData(progressQuery(player).queryKey, saved),
  })

/** Merges saved progress in once per player, then saves whenever it grows. */
export function useProgressSync() {
  const player = usePlayerId()
  const { found, stamps } = useProgress()
  const saved = useQuery({ ...progressQuery(player ?? ''), enabled: !!player })
  const save = useMutation(saveProgress(player ?? ''))
  // Ready once the server's copy is in, or there's none to be had.
  const ready = !!player && (saved.isSuccess || saved.isError)
  // Once per player: the guest's at start, the account's after signing in.
  const merged = useRef<string | null>(null)
  useEffect(() => {
    if (!saved.data || merged.current === player) return
    merged.current = player
    mergeSaved(saved.data)
  }, [saved.data, player])

  const size = found.size + stamps.size
  const { mutate } = save
  useEffect(() => {
    if (!ready || size === 0) return
    // A little delay so a burst of finds goes up as one save.
    const t = setTimeout(() => mutate({ found: [...found], stamps: [...stamps] }), 1500)
    return () => clearTimeout(t)
  }, [ready, size, found, stamps, mutate])
}
