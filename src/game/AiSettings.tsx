import { useState } from 'react'
import { Button } from '../ui'
import { useQuery } from '@tanstack/react-query'
import { openRouterModelsQuery } from '../query/queries'
import { DEFAULT_MODEL, KEY_LIMIT_USD, aiFromKey, loadAi, openRouterKeyPage, saveAi, signInOpenRouter, type AiSettings } from './ai'
import { FREE_ACCOUNT, type AiAllowance } from './free-ai'
import { paysByCard, setPaysByCard, useAllowance } from './game-ai'
import { yen } from './shop'
import { canListen } from './speech'

/** Models worth suggesting for quick in-character replies. */
const GOOD = /claude-(haiku|sonnet)|gemini-[\d.]+-flash|gpt-[\d.o]+-mini|deepseek-chat|qwen3/

const goodModels = (all: string[]) => all.filter((m) => GOOD.test(m)).sort()

/** The AI settings window: connect your own AI for live conversations. */
/** Why free replies are held back (worker/abuse.ts). */
const HELD_NOTE: Record<NonNullable<AiAllowance['held']>, string> = {
  email: 'Free replies need an account with your usual email address. ',
  network: 'Accounts on this network have had their free replies this week. ',
  busy: 'Lots of people are using them right now; back within the hour. ',
  blocked: 'They’re off from this network until tomorrow. ',
}

export function AiSettingsPanel() {
  const [ai, setAi] = useState<AiSettings | null>(loadAi)
  const [key, setKey] = useState('')
  const [bad, setBad] = useState(false)
  const allowance = useAllowance()
  const [pay, setPay] = useState(paysByCard)
  const models = useQuery({ ...openRouterModelsQuery(), select: goodModels, enabled: ai?.provider === 'openrouter' }).data ?? []
  const update = (s: AiSettings | null) => {
    saveAi(s)
    setAi(s)
  }

  return (
    <div className="flex flex-col gap-4 text-[0.95em] leading-relaxed">
      {allowance?.on && !ai && (
        <div className="corner-sm flex flex-col gap-2 bg-matcha/15 px-3 py-2 shadow-[inset_0_0_0_1.5px_var(--color-matcha)]">
          <p>
            🎁 <b>Free replies left: {allowance.left} of {allowance.of}.</b> Everyone on the street answers whatever you say, in character.{' '}
            {allowance.paused ? 'Paused until midnight Tokyo time. ' : ''}
            {!allowance.paused && allowance.held ? HELD_NOTE[allowance.held] : ''}
          </p>
          {allowance.signedIn ? (
            <label className="flex items-center gap-2 text-[0.9em]">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-kin)]"
                checked={pay}
                onChange={(e) => {
                  setPay(e.target.checked)
                  setPaysByCard(e.target.checked)
                }}
              />
              <span>
                When they’re used up, pay {yen(allowance.yen)} a reply from my KAERU card
                {allowance.balance !== null ? ` (${yen(allowance.balance)} on it)` : ''}. Asks again next visit.
              </span>
            </label>
          ) : (
            <p className="text-[0.85em] text-paper-dim">Make an account for {FREE_ACCOUNT} more free replies, then pay {yen(allowance.yen)} a reply from your card after that.</p>
          )}
        </div>
      )}
      <p>
        {allowance?.on ? 'Want as many as you like?' : 'Anyone on the street answers the stock questions for free.'} <b>Use your own key</b> (OpenRouter or Anthropic) and they’ll answer whatever you say, in character, with a note on your
        Japanese when something could be more natural. It uses your account, so you pay your provider for what you use (a chat costs about a cent or less).
      </p>
      <p className="corner-sm bg-ink-3 px-3 py-2 text-[0.9em]">
        🔒 <b>Your key stays on this device.</b> It’s never sent to Naka Naka’s server or saved to your Naka Naka account: your browser talks straight to{' '}
        {ai?.provider === 'anthropic' ? 'Anthropic' : ai ? 'OpenRouter' : 'OpenRouter or Anthropic'}. On another device, connect your key there too. Switching accounts removes
        it from this device.
      </p>
      {ai ? (
        <div className="corner-sm flex flex-col gap-3 bg-ink-3 p-3">
          <p>
            ✅ Connected to <b>{ai.provider === 'openrouter' ? 'OpenRouter' : 'Anthropic'}</b>
            {ai.via === 'signin' ? ' (signed in)' : ` (key …${ai.key.slice(-4)})`}.
          </p>
          <label className="flex flex-col gap-1 text-[0.85em]">
            Model
            <input
              className="corner-sm h-9 bg-ink px-2 text-paper outline-none focus:shadow-[inset_0_0_0_2px_var(--color-kin)]"
              list="ai-models"
              value={ai.model}
              onChange={(e) => update({ ...ai, model: e.target.value })}
              onKeyDown={(e) => e.stopPropagation()}
            />
            <datalist id="ai-models">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => update({ ...ai, model: DEFAULT_MODEL[ai.provider] })}>
              Default model
            </Button>
            {ai.provider === 'openrouter' && (
              <Button size="sm" variant="outline" onClick={() => void openRouterKeyPage(ai.key).then((u) => window.open(u, '_blank', 'noopener'))}>
                Spending cap &amp; revoke ↗
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => update(null)}>
              Disconnect
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Button variant="gold" size="lg" onClick={() => void signInOpenRouter()}>
            Sign in with OpenRouter
          </Button>
          <p className="text-[0.8em] text-paper-dim">
            OpenRouter lets one account use Claude, Gemini, GPT and others. It makes a key just for Naka Naka, capped at ${KEY_LIMIT_USD} and good for 90 days; you can
            change or revoke it on OpenRouter any time. You’ll come back here after signing in (your character and progress are kept).
          </p>
          <details className="flex flex-col gap-1 text-[0.85em]">
            <summary className="cursor-pointer text-paper-dim hover:text-paper">Advanced: paste an API key instead</summary>
            <span className="mt-1 block">OpenRouter (sk-or-…) or Anthropic (sk-ant-…). Best to make a separate key with a spending limit for this.</span>
            <div className="flex gap-2">
              <input
                type="password"
                className="corner-sm h-10 min-w-0 flex-1 bg-ink-3 px-3 text-paper outline-none focus:shadow-[inset_0_0_0_2px_var(--color-kin)]"
                value={key}
                placeholder="sk-…"
                autoComplete="off"
                onChange={(e) => {
                  setKey(e.target.value)
                  setBad(false)
                }}
                onKeyDown={(e) => e.stopPropagation()}
              />
              <Button
                onClick={() => {
                  const s = aiFromKey(key)
                  if (!s) return setBad(true)
                  setKey('')
                  update(s)
                }}
              >
                Use key
              </Button>
            </div>
            {bad && <span className="text-shu">That doesn’t look like an OpenRouter or Anthropic key.</span>}
          </details>
        </div>
      )}
      {!canListen() && <p className="text-[0.8em] text-paper-dim">This browser has no speech recognition, so type your side (Chrome, Edge and Safari can listen).</p>}
    </div>
  )
}
