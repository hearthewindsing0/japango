-- Accounts (worker/auth.ts, worker/account.ts). Players start as guests
-- (a random id in the browser); signing in saves the guest into an
-- account, which then owns its player, card, character and bonds.

-- Better Auth's tables, as its schema generator writes them for
-- better-auth 1.7 with the passkey and magic-link plugins and rate limits
-- kept in the database. Regenerate after upgrading Better Auth or adding
-- a plugin (see "Accounts" in the README).
CREATE TABLE IF NOT EXISTS "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);
CREATE TABLE IF NOT EXISTS "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);
CREATE TABLE IF NOT EXISTS "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);
CREATE TABLE IF NOT EXISTS "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);
CREATE TABLE IF NOT EXISTS "passkey" ("id" text not null primary key, "name" text, "publicKey" text not null, "userId" text not null references "user" ("id") on delete cascade, "credentialID" text not null, "counter" integer not null, "deviceType" text not null, "backedUp" integer not null, "transports" text, "createdAt" date, "aaguid" text);
CREATE TABLE IF NOT EXISTS "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
CREATE INDEX IF NOT EXISTS "session_userId_idx" on "session" ("userId");
CREATE INDEX IF NOT EXISTS "account_userId_idx" on "account" ("userId");
CREATE INDEX IF NOT EXISTS "verification_identifier_idx" on "verification" ("identifier");
CREATE INDEX IF NOT EXISTS "passkey_userId_idx" on "passkey" ("userId");
CREATE INDEX IF NOT EXISTS "passkey_credentialID_idx" on "passkey" ("credentialID");

-- A player belongs to at most one account, and an account has one player.
-- A guest saved into an account that already had a player is merged into
-- it and remembers where it went (merged_into), so it can't be used again.
ALTER TABLE players ADD COLUMN user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE players ADD COLUMN merged_into TEXT;
-- The character from the creator (src/game/avatar.ts), as JSON.
ALTER TABLE players ADD COLUMN avatar TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS players_user ON players (user_id) WHERE user_id IS NOT NULL;

-- Cards follow the account too. A guest's card saved into an account that
-- already had one moves its yen over and is closed.
ALTER TABLE cards ADD COLUMN user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE cards ADD COLUMN closed_at TEXT;
CREATE INDEX IF NOT EXISTS cards_user ON cards (user_id) WHERE user_id IS NOT NULL;

-- A new ledger kind, 'move': yen moved from one card to another (item =
-- the other card's number). SQLite can't change a CHECK, so the table is
-- rebuilt with the same rows.
PRAGMA defer_foreign_keys = true;
CREATE TABLE card_ledger_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL REFERENCES cards(id),
  amount INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('starter', 'charge', 'pay', 'refund', 'move')),
  item TEXT,
  ref TEXT UNIQUE,
  cents INTEGER,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO card_ledger_new (id, card_id, amount, kind, item, ref, cents, at)
  SELECT id, card_id, amount, kind, item, ref, cents, at FROM card_ledger;
DROP TABLE card_ledger;
ALTER TABLE card_ledger_new RENAME TO card_ledger;
CREATE INDEX IF NOT EXISTS card_ledger_card ON card_ledger (card_id, id);
