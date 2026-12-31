-- The rebuilt crossword: the admin writes the questions, and publishing freezes a copy of the grid.
CREATE TABLE quizzes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  number TEXT NOT NULL DEFAULT '',
  -- Where the puzzle is embedded, for the newsletter link and for anyone who opens the bare page
  post_url TEXT NOT NULL DEFAULT '',
  credit TEXT NOT NULL DEFAULT '',
  seed INTEGER NOT NULL DEFAULT 1,
  -- JSON: [{ id, answer, clue, hint }], in the admin's order, unfinished rows included
  questions TEXT NOT NULL DEFAULT '[]',
  -- JSON: the grid built from the questions
  grid TEXT NOT NULL,
  -- JSON: the grid players get, frozen at publish. NULL until the first publish
  live TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX quizzes_status_published ON quizzes (status, published_at);

-- One row per person per puzzle played. The id is random and made in the browser: no names, no emails.
CREATE TABLE plays (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  seconds INTEGER,
  hints INTEGER,
  -- JSON: ids of the questions that needed help
  helped TEXT NOT NULL DEFAULT '[]',
  rating TEXT CHECK (rating IN ('easy', 'right', 'hard'))
);
CREATE INDEX plays_quiz ON plays (quiz_id, finished_at);

-- A Ghost member's progress. member is Ghost's own random member uuid, never an email.
CREATE TABLE saves (
  member TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (member, quiz_id, version)
);

-- Extra people who may sign in to the admin, on top of the team's own email domain.
CREATE TABLE admins (email TEXT PRIMARY KEY);
CREATE TABLE admin_sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE admin_attempts (kind TEXT NOT NULL, email TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX admin_attempts_recent ON admin_attempts (kind, at);

-- Carry the first two puzzles over with their ids, so embeds already out there keep working. The old
-- puzzles table stays as it was.
INSERT INTO quizzes (id, name, credit, seed, questions, grid, live, version, status, created_at, updated_at, published_at)
SELECT id, title, 'Clues written from Wikipedia (CC BY-SA 4.0).', seed, q, g, CASE WHEN status = 'published' THEN g END,
  CASE WHEN status = 'published' THEN 1 ELSE 0 END, status, created_at, updated_at, published_at
FROM (
  SELECT p.*,
    (SELECT json_group_array(json_object('id', lower(w.value ->> 'answer'), 'answer', w.value ->> 'answer', 'clue', w.value ->> 'clue', 'hint', ''))
      FROM json_each(p.words) w) AS q,
    json_object('width', p.layout ->> 'width', 'height', p.layout ->> 'height', 'unplaced', json('[]'), 'placements',
      (SELECT json(json_group_array(json_object('id', lower(w.value ->> 'answer'), 'number', w.value ->> 'number', 'dir', w.value ->> 'dir',
        'row', w.value ->> 'row', 'col', w.value ->> 'col', 'answer', w.value ->> 'answer',
        'size', CAST(length(w.value ->> 'answer') AS TEXT), 'clue', w.value ->> 'clue', 'hint', '')))
      FROM json_each(p.layout, '$.placements') w)) AS g
  FROM puzzles p
);
