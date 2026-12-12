// Prints the git commit the staging Worker is running right now: the tag
// Deploy staging puts on each version (wrangler deploy --tag <sha>). Used by
// Deploy production, so it ships exactly what was checked on staging.
import { execFileSync } from 'node:child_process'

// Wrangler can print plain lines to stdout even with --json (e.g. "There is
// a newer version of Wrangler available ..." after a config warning), so
// parse only the JSON (object or array) in the output.
const wrangler = (...args) => {
  const out = execFileSync('bunx', ['wrangler', ...args, '--env', 'staging', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  const start = out.search(/^[[{]/m)
  if (start < 0) throw new Error(`wrangler ${args.join(' ')} printed no JSON:\n${out}`)
  return JSON.parse(out.slice(start, Math.max(out.lastIndexOf('}'), out.lastIndexOf(']')) + 1))
}

const deployment = wrangler('deployments', 'status')
const versions = (deployment.versions ?? []).filter((v) => v.percentage > 0)
if (versions.length !== 1) throw new Error(`Staging is running ${versions.length} versions at once; pick a commit by hand.`)
const tagOf = (v) => v.annotations?.['workers/tag'] ?? ''
const isCommit = (tag) => /^[0-9a-f]{40}$/.test(tag)
const activeId = versions[0].version_id
let tag = tagOf(wrangler('versions', 'view', activeId))
if (!isCommit(tag)) {
  // Deploy staging gives the Worker its secrets after deploying, and each
  // secret change makes a new, untagged version with the same code. Walk
  // back over those to the upload they came from.
  const list = wrangler('versions', 'list') // oldest first, last 10
  let i = list.findIndex((v) => v.id === activeId)
  while (i >= 0 && !isCommit(tagOf(list[i])) && list[i].annotations?.['workers/triggered_by'] === 'secret') i--
  tag = i >= 0 ? tagOf(list[i]) : ''
}
if (!isCommit(tag)) throw new Error('Staging\'s version has no commit tag (deployed by hand?); pick a commit by hand.')
console.log(tag)
