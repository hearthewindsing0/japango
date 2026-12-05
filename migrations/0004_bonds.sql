-- People remember the player (src/game/bonds.ts): one row per player and
-- person they've talked to, the bond as JSON (times met, warmth, a few
-- remembered facts). `updated` is the browser's ms timestamp; the newer
-- copy wins. (0003 is the KAERU card's.)
CREATE TABLE IF NOT EXISTS bonds (
  player_id TEXT NOT NULL REFERENCES players(id),
  person TEXT NOT NULL,
  data TEXT NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (player_id, person)
);
