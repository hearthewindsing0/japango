// Every query the game makes, in one place: what it fetches, its key and
// how long its answer stays good. Components use them with useQuery /
// useSuspenseQuery; game code outside React with queryClient.fetchQuery.
//
// Keys start with what the data is, then its area:
//   ['map', area] · ['tile', area, builtAt, col_row] · ['dict', area] ·
//   ['kanji', area] · ['talk', area] · ['life', area] · ['life', area, file] ·
//   ['trains', area, 'timetable' | 'live'] · ['clip', path] · ['weather'] ·
//   ['sounds', 'credits'] · ['voices', 'eleven'] · ['progress', player] ·
//   ['bonds', player] · ['card'] · ['ai', 'openrouter-models']
import { queryOptions } from '@tanstack/react-query'
import type { Dict, Kanji } from '../game/dict'
import { LIFE_FILES, buildLife, type LifeFiles } from '../game/life'
import { checkManifest, mapBase, parseTile, tileKey, tileUrl, type GameMap, type Manifest, type TileFile } from '../game/map'
import { fetchWeather } from '../game/sky'
import type { Talk } from '../game/talk'
import type { Live, Timetable } from '../game/trains'
import { ELEVEN_CAST } from '../game/voices'
import { queryClient } from './client'
import { HttpError, getJson, site } from './http'

// ---- The map ----

export const manifestQuery = (area: string) =>
  queryOptions({
    queryKey: ['map', area],
    queryFn: async ({ signal }) => checkManifest(area, await getJson<Manifest>(`${mapBase(area)}manifest.json`, { signal })),
  })

/** One 256 m tile, unpacked. Tiles are versioned by the map's build time,
 *  so a loaded one never goes stale. Tiles the player has walked away from
 *  stay a minute (walking back is instant), then go, which keeps phones
 *  within their memory. */
export const tileQuery = (map: GameMap, col: number, row: number) =>
  queryOptions({
    queryKey: ['tile', map.id, map.builtAt ?? '', tileKey(col, row)],
    queryFn: async ({ signal }) => parseTile(map, col, row, await getJson<TileFile>(tileUrl(map, col, row), { signal })),
    gcTime: 60_000,
  })

// ---- Words and talk ----

export const dictQuery = (area: string) =>
  queryOptions({
    queryKey: ['dict', area],
    queryFn: ({ signal }) => getJson<Dict>(site(`dict/${area}.json`), { signal }),
  })

/** Kanji details (meanings, readings, strokes): only once a word card opens. */
export const kanjiQuery = (area: string) =>
  queryOptions({
    queryKey: ['kanji', area],
    queryFn: async ({ signal }) => (await getJson<{ kanji: Record<string, Kanji> }>(site(`dict/${area}.kanji.json`), { signal })).kanji,
  })

export const talkQuery = (area: string) =>
  queryOptions({
    queryKey: ['talk', area],
    queryFn: ({ signal }) => getJson<Talk>(site(`talk/${area}.json`), { signal }),
  })

/** A voiced line, as bytes (decoded per AudioContext by whoever plays it). */
export const clipQuery = (path: string) =>
  queryOptions({
    queryKey: ['clip', path],
    queryFn: async ({ signal }) => {
      const url = site(path)
      const res = await fetch(url, { signal })
      if (!res.ok) throw new HttpError(res.status, url)
      return res.arrayBuffer()
    },
    gcTime: 5 * 60_000,
  })

// ---- The people of the area ----

/** One of the area's life files, as it is (the riders read them too). */
export const lifeFileQuery = <F extends (typeof LIFE_FILES)[number]>(area: string, file: F) =>
  queryOptions({
    queryKey: ['life', area, file],
    queryFn: ({ signal }) => getJson<LifeFiles[F]>(site(`life/${area}/${file}.json`), { signal }),
  })

/** Everyone's day, put together from the four files. */
export const lifeQuery = (area: string) =>
  queryOptions({
    queryKey: ['life', area],
    queryFn: async () => {
      const [people, outings, conversations, places] = await Promise.all(LIFE_FILES.map((f) => queryClient.fetchQuery(lifeFileQuery(area, f))))
      return buildLife({ people, outings, conversations, places } as LifeFiles)
    },
  })

// ---- Trains ----

export const timetableQuery = (area: string) =>
  queryOptions({
    queryKey: ['trains', area, 'timetable'],
    queryFn: ({ signal }) => getJson<Timetable>(site(`trains/${area}.json`), { signal }),
  })

/** Live delays and line status (worker/trains-live.ts), every minute while
 *  the game is on screen. */
export const liveTrainsQuery = (area: string) =>
  queryOptions({
    queryKey: ['trains', area, 'live'],
    queryFn: async ({ signal }) => {
      const live = await getJson<Live>(`/api/trains/live?area=${encodeURIComponent(area)}`, { signal })
      if (typeof live.at !== 'number') throw new Error('Live trains: bad answer')
      return live
    },
    staleTime: 50_000,
    refetchInterval: 60_000,
    retry: 1,
    structuralSharing: true,
  })

// ---- Weather, sounds, voices ----

/** Roppongi's weather (Open-Meteo), every 15 minutes; kept for the next
 *  visit so the sky is right from the first frame. */
export const weatherQuery = () =>
  queryOptions({
    queryKey: ['weather'],
    queryFn: fetchWeather,
    staleTime: 10 * 60_000,
    refetchInterval: 15 * 60_000,
    structuralSharing: true,
    meta: { persist: true },
  })

export const soundCreditsQuery = () =>
  queryOptions({
    queryKey: ['sounds', 'credits'],
    queryFn: ({ signal }) => getJson<{ sounds?: Record<string, unknown> }>(site('sounds/credits.json'), { signal }),
    meta: { persist: true },
  })

/** Whether the street has its ElevenLabs voices (the cast file is there). */
export const elevenCastQuery = () =>
  queryOptions({
    queryKey: ['voices', 'eleven'],
    queryFn: ({ signal }) =>
      getJson<unknown>(site(ELEVEN_CAST), { signal }).then(
        () => true,
        (e) => (e instanceof HttpError && e.status === 404 ? false : Promise.reject(e)),
      ),
  })

// ---- Bring-your-own AI ----

/** OpenRouter's models, for the picker in AI settings (public list). */
export const openRouterModelsQuery = () =>
  queryOptions({
    queryKey: ['ai', 'openrouter-models'],
    queryFn: async ({ signal }) => (await getJson<{ data: { id: string }[] }>('https://openrouter.ai/api/v1/models', { signal })).data.map((m) => m.id),
    staleTime: 24 * 3600_000,
    meta: { persist: true },
  })
