CREATE TABLE puzzles (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  seed INTEGER NOT NULL DEFAULT 1,
  -- JSON: [{ answer, clue, evidence }] the grid is built from
  words TEXT NOT NULL,
  -- JSON: checked words that did not make the cut, ready to swap in
  spare TEXT NOT NULL DEFAULT '[]',
  -- JSON: [{ title, url }] pages the puzzle was written from
  sources TEXT NOT NULL DEFAULT '[]',
  -- JSON: the Layout from the crossword package
  layout TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);

CREATE INDEX puzzles_status_published ON puzzles (status, published_at);
