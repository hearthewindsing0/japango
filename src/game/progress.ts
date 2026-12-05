// Saves found places and stamps to the game's API (Cloudflare D1), so they
// survive a cleared browser. The browser keeps its own copy too and stays
// the source of truth while offline; the two are merged (progress only
// grows). Players are anonymous: a random id kept in this browser.
import { mutationOptions, queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { queryClient } from '../query/client'
import { getJson, sendJson } from '../query/http'

// Not 'japango.player': the saved character (avatar.ts) took that name,
// and overwrote the id with itself. An id still kept there moves over.
const KEY = 'japango.playerId'
const OLD_KEY = 'japango.player'
const UUID = /^[0-9a-f-]{36}$/

export function playerId() {
  try {
    let id = localStorage.getItem(KEY)
    const old = localStorage.getItem(OLD_KEY)
    if (!id && old && UUID.test(old)) {
      id = old
      localStorage.setItem(KEY, id)
    }
    if (!id || !UUID.test(id)) {
      id = crypto.randomUUID()
      localStorage.setItem(KEY, id)
    }
    return id
  } catch {
    return null
  }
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

/** Merges saved progress in once at start, then saves whenever it grows. */
export function useProgressSync(found: Set<string>, stamps: Set<string>, merge: (saved: Saved) => void) {
  const player = useState(playerId)[0]
  const saved = useQuery({ ...progressQuery(player ?? ''), enabled: !!player })
  const save = useMutation(saveProgress(player ?? ''))
  // Ready once the server's copy is in, or there's none to be had.
  const ready = !!player && (saved.isSuccess || saved.isError)
  const mergeRef = useRef(merge)
  mergeRef.current = merge

  const merged = useRef(false)
  useEffect(() => {
    if (merged.current || !saved.data) return
    merged.current = true
    mergeRef.current(saved.data)
  }, [saved.data])

  const size = found.size + stamps.size
  const { mutate } = save
  useEffect(() => {
    if (!ready || size === 0) return
    // A little delay so a burst of finds goes up as one save.
    const t = setTimeout(() => mutate({ found: [...found], stamps: [...stamps] }), 1500)
    return () => clearTimeout(t)
  }, [ready, size, found, stamps, mutate])
}
