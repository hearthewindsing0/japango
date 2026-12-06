// Refreshes worker/disposable-domains.ts, the throwaway-email domains that
// can't get a sign-in link or free AI replies (worker/abuse.ts), from the
// community list at github.com/disposable-email-domains (CC0).
//
//   bun scripts/disposable-domains.mjs
import { writeFileSync } from 'node:fs'

const URL_ = 'https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf'
const res = await fetch(URL_)
if (!res.ok) throw new Error(`${res.status} fetching the list`)
const domains = [...new Set((await res.text()).split('\n').map((d) => d.trim().toLowerCase()).filter((d) => d && !d.startsWith('#')))].sort()
if (domains.length < 1000) throw new Error(`Only ${domains.length} domains; not replacing the list`)
writeFileSync(
  new URL('../worker/disposable-domains.ts', import.meta.url),
  `// Throwaway-email domains (${domains.length}), from github.com/disposable-email-domains
// (CC0). Made by scripts/disposable-domains.mjs; don't edit by hand.
export const DISPOSABLE = ${JSON.stringify(domains.join('\n'))}\n`,
)
console.log(`${domains.length} domains`)
