-- People who asked for news from the landing page (index.html, POST
-- /api/news in worker/news.ts). Just the address and when; nothing is
-- sent from here yet.
CREATE TABLE IF NOT EXISTS news_signups (
  email TEXT PRIMARY KEY,
  lang TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
