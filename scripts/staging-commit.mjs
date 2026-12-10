// Prints the git commit the staging Worker is running right now: the tag
// Deploy staging puts on each version (wrangler deploy --tag <sha>). Used by
// Deploy production, so it ships exactly what was checked on staging.
import { execFileSync } from 'node:child_process'

// Wrangler can print plain lines to stdout even with --json (e.g. "There is
// a newer version of Wrangler available ..." after a config warning), so
// parse only the JSON object in the output.
const wrangler = (...args) => {
  const out = execFileSync('bunx', ['wrangler', ...args, '--env', 'staging', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  const start = out.indexOf('{')
  const end = out.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error(`wrangler ${args.join(' ')} printed no JSON:\n${out}`)
  return JSON.parse(out.slice(start, end + 1))
}

const deployment = wrangler('deployments', 'status')
const versions = (deployment.versions ?? []).filter((v) => v.percentage > 0)
if (versions.length !== 1) throw new Error(`Staging is running ${versions.length} versions at once; pick a commit by hand.`)
const version = wrangler('versions', 'view', versions[0].version_id)
const tag = version.annotations?.['workers/tag'] ?? ''
if (!/^[0-9a-f]{40}$/.test(tag)) throw new Error('Staging\'s version has no commit tag (deployed by hand?); pick a commit by hand.')
console.log(tag)
