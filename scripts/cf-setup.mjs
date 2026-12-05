// Makes sure the Cloudflare resources the Worker uses exist (the D1
// database and the R2 bucket), and writes the database's id into
// wrangler.toml for this run. Needs CLOUDFLARE_API_TOKEN and
// CLOUDFLARE_ACCOUNT_ID. Safe to run every time.
//
//   bun scripts/cf-setup.mjs                 the live game (Worker nakanaka)
//   bun scripts/cf-setup.mjs --env staging   staging (Worker nakanaka-staging)
//
// Staging has its own database but reads the live R2 bucket (see the
// [env.staging] part of wrangler.toml).
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'

const env = process.argv.includes('--env') ? process.argv[process.argv.indexOf('--env') + 1] : ''
if (env && env !== 'staging') throw new Error(`Unknown environment ${env}`)

// Named before the game became Naka Naka; Cloudflare can't rename them.
const DB = env === 'staging' ? 'nakanaka-staging' : 'japango'
const BUCKET = 'japango-tiles'
const wrangler = (...args) => execFileSync('bunx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const findDb = () => JSON.parse(wrangler('d1', 'list', '--json')).find((d) => d.name === DB)
let db = findDb()
if (!db) {
  console.log(`Creating D1 database ${DB}`)
  wrangler('d1', 'create', DB)
  db = findDb()
}
if (!db) throw new Error('Could not find or create the D1 database')
console.log(`D1 ${DB}: ${db.uuid}`)

try {
  wrangler('r2', 'bucket', 'create', BUCKET)
  console.log(`Created R2 bucket ${BUCKET}`)
} catch (e) {
  if (!/already exists|already own/i.test(String(e.stderr ?? e))) throw e
  console.log(`R2 bucket ${BUCKET} exists`)
}

// Fill in the id on every binding of this database (staging's own and its
// previews'), leaving the other environment's alone.
const toml = await readFile('wrangler.toml', 'utf8')
const re = new RegExp(`(database_name = "${DB}"\\s*\\n\\s*(?:#[^\\n]*\\n\\s*)*database_id = ")[^"]*"`, 'g')
const out = toml.replace(re, `$1${db.uuid}"`)
if (out === toml && !toml.includes(db.uuid)) throw new Error(`No database_id for ${DB} in wrangler.toml`)
await writeFile('wrangler.toml', out)
