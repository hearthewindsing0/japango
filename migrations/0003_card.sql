-- The カエルカード (KAERU card): each browser's tap-to-pay IC card
-- (worker/card.ts). A card is known by the hash of a random token kept in
-- an HttpOnly cookie; the token itself is never stored.
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  -- The number printed on the card (for support), made from the id.
  number TEXT NOT NULL,
  -- Yen on the card: always the sum of its ledger, kept here for speed.
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  -- The buyer's email from their last Stripe charge, to find a lost card.
  email TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Every yen in or out. kind: 'starter' (a new card's gift), 'charge' (a
-- paid top-up; ref = the Stripe Checkout session, so each pays once),
-- 'pay' (a fare, a drink...), 'refund'.
CREATE TABLE IF NOT EXISTS card_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL REFERENCES cards(id),
  amount INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('starter', 'charge', 'pay', 'refund')),
  item TEXT,
  ref TEXT UNIQUE,
  cents INTEGER,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS card_ledger_card ON card_ledger (card_id, id);
