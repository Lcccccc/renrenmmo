CREATE TABLE IF NOT EXISTS platform_state (
  id         integer PRIMARY KEY CHECK (id = 1),
  data       jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
