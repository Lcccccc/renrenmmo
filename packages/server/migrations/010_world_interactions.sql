CREATE TABLE world_chests (
  world_key text NOT NULL,
  object_id text NOT NULL,
  generation integer NOT NULL DEFAULT 0 CHECK (generation >= 0),
  ready_at timestamptz NOT NULL DEFAULT '-infinity',
  last_transfer_id uuid,
  PRIMARY KEY (world_key, object_id)
);
