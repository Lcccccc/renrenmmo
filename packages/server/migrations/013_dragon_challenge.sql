-- 场次跨越等级轮回递增。冷却使用绝对时间，重启不用重新计时。
CREATE TABLE world_dragons (
  world_key text PRIMARY KEY,
  defeats integer NOT NULL DEFAULT 0 CHECK (defeats >= 0),
  ready_at timestamptz,
  last_battle_id uuid
);

CREATE TABLE dragon_rewards (
  world_key text NOT NULL REFERENCES world_dragons(world_key),
  encounter integer NOT NULL CHECK (encounter > 0),
  character_id integer NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  xp integer NOT NULL CHECK (xp >= 0),
  gold integer NOT NULL CHECK (gold >= 0),
  sigils integer NOT NULL CHECK (sigils >= 0),
  embers integer NOT NULL CHECK (embers >= 0),
  story boolean NOT NULL,
  equipment text,
  claimed_by uuid,
  claimed_at timestamptz,
  PRIMARY KEY (world_key, encounter, character_id),
  CHECK ((claimed_by IS NULL) = (claimed_at IS NULL))
);
CREATE UNIQUE INDEX dragon_one_equipment ON dragon_rewards(world_key, encounter) WHERE equipment IS NOT NULL;
CREATE INDEX dragon_unclaimed ON dragon_rewards(character_id, encounter) WHERE claimed_by IS NULL;
