// The game's own saved data in the browser, in IndexedDB: relationships
// now, and later story progress, phone messages and the bag. Unlike
// localStorage it holds far more than a few MB and doesn't block the game
// while it writes. Small settings (mute, HUD size, tips seen) stay in
// localStorage.
//
// It is still the browser's: clearing site data wipes it, and Safari drops
// it after 7 days without a visit, so anything that matters is also saved
// to the server (D1). We ask the browser to treat it as persistent where it
// allows.
//
// One database, one object store; each kind of data is a prefix on the key
// ("bonds:c001-aoi"), so adding a kind never needs a schema upgrade.

const DB = 'nakanaka'
const KV = 'kv'

let opening: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  if (opening) return opening
  opening = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(KV)) req.result.createObjectStore(KV)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null) // no IndexedDB here: memory only until the page closes
    }
  })
  // Once per visit: ask not to be evicted under storage pressure.
  if (typeof navigator !== 'undefined') void navigator.storage?.persist?.()?.catch(() => false)
  return opening
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

/** Whether saves really reach IndexedDB (not just memory). */
export async function durable() {
  return (await open()) !== null
}

export interface Store<T> {
  get(key: string): Promise<T | undefined>
  /** Every entry of this kind. */
  all(): Promise<Map<string, T>>
  set(key: string, value: T): Promise<void>
  setMany(entries: [string, T][]): Promise<void>
  delete(key: string): Promise<void>
}

/** The saved entries of one kind, e.g. store<Bond>('bonds'). */
export function store<T>(kind: string): Store<T> {
  const prefix = `${kind}:`
  const memory = new Map<string, T>()
  const tx = async (mode: IDBTransactionMode) => (await open())?.transaction(KV, mode).objectStore(KV) ?? null
  return {
    async get(key) {
      const s = await tx('readonly')
      return s ? ((await done(s.get(prefix + key))) as T | undefined) : memory.get(key)
    },
    async all() {
      const s = await tx('readonly')
      if (!s) return new Map(memory)
      const range = IDBKeyRange.bound(prefix, `${prefix}￿`)
      const [keys, values] = await Promise.all([done(s.getAllKeys(range)), done(s.getAll(range))])
      return new Map(keys.map((k, i) => [String(k).slice(prefix.length), values[i] as T]))
    },
    async set(key, value) {
      await this.setMany([[key, value]])
    },
    async setMany(entries) {
      const s = await tx('readwrite')
      if (!s) {
        for (const [k, v] of entries) memory.set(k, v)
        return
      }
      for (const [k, v] of entries) s.put(v, prefix + k)
      await new Promise<void>((resolve, reject) => {
        s.transaction.oncomplete = () => resolve()
        s.transaction.onerror = () => reject(s.transaction.error)
      })
    },
    async delete(key) {
      const s = await tx('readwrite')
      if (s) await done(s.delete(prefix + key))
      else memory.delete(key)
    },
  }
}

/** Everything saved here, of every kind, gone (signing out on a shared
 *  computer, account.ts). */
export async function clearStore() {
  const db = await open()
  if (!db) return
  const s = db.transaction(KV, 'readwrite').objectStore(KV)
  await done(s.clear())
}
