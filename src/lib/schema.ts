// Idempotent schema, applied automatically the first time the app talks to
// the database. Dates are stored as 'YYYY-MM-DD' text in the house timezone.
// Bump SCHEMA_VERSION whenever SCHEMA changes so running apps re-apply it.
export const SCHEMA_VERSION = "3";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  color TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS visits (
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  count INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chores (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'plate',
  counts JSONB NOT NULL,
  slot_names JSONB NOT NULL DEFAULT '[]',
  start_day TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chore_members (
  chore_id INT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position INT NOT NULL,
  base INT NOT NULL DEFAULT 0,
  PRIMARY KEY (chore_id, user_id)
);

CREATE TABLE IF NOT EXISTS chore_conflicts (
  a INT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  b INT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  PRIMARY KEY (a, b)
);

CREATE TABLE IF NOT EXISTS days_off (
  day TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS day_overrides (
  day TEXT NOT NULL,
  chore_id INT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  count INT NOT NULL,
  PRIMARY KEY (day, chore_id)
);

CREATE TABLE IF NOT EXISTS day_notes (
  day TEXT PRIMARY KEY,
  note TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS away (
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS assignments (
  id SERIAL PRIMARY KEY,
  day TEXT NOT NULL,
  chore_id INT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  slot INT NOT NULL,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  rotation_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  origin TEXT NOT NULL DEFAULT 'auto',
  is_penalty BOOLEAN NOT NULL DEFAULT FALSE,
  done_at TIMESTAMPTZ,
  UNIQUE (day, chore_id, slot)
);
CREATE INDEX IF NOT EXISTS assignments_day_idx ON assignments(day);
CREATE INDEX IF NOT EXISTS assignments_user_idx ON assignments(user_id, day);

CREATE TABLE IF NOT EXISTS penalties (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chore_id INT REFERENCES chores(id) ON DELETE SET NULL,
  source_assignment_id INT REFERENCES assignments(id) ON DELETE SET NULL,
  earliest_day TEXT NOT NULL,
  applied_assignment_id INT REFERENCES assignments(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trades (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  from_user INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_assignment INT REFERENCES assignments(id) ON DELETE SET NULL,
  to_assignment INT REFERENCES assignments(id) ON DELETE SET NULL,
  from_label TEXT NOT NULL DEFAULT '',
  to_label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  loser INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS proposals (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  payload JSONB NOT NULL,
  summary TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closes_at TIMESTAMPTZ NOT NULL,
  decided_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS votes (
  proposal_id INT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  yes BOOLEAN NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, user_id)
);

CREATE TABLE IF NOT EXISTS feedback (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nudges (
  id SERIAL PRIMARY KEY,
  from_user INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_id INT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  seen BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activity (
  id SERIAL PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  text TEXT NOT NULL
);

INSERT INTO settings (key, value) VALUES
  ('max_per_day', '1'),
  ('penalty_on', '1'),
  ('timezone', 'UTC')
ON CONFLICT (key) DO NOTHING;

-- v2: the admin's avatar was black, which vanished in dark mode.
UPDATE users SET color = '#78716C' WHERE role = 'admin' AND color = '#171717';

-- v3: harder chores can count as more than one in the weekly balance.
ALTER TABLE chores ADD COLUMN IF NOT EXISTS effort INT NOT NULL DEFAULT 1;

-- v3: phones that asked for reminders.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO settings (key, value) VALUES ('schema_version', '${SCHEMA_VERSION}')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
`;
