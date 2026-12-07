ALTER TABLE characters
  ADD COLUMN warehouse_slots jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN warehouse_gold integer NOT NULL DEFAULT 0 CHECK (warehouse_gold BETWEEN 0 AND 999999999),
  ADD COLUMN merit integer NOT NULL DEFAULT 0 CHECK (merit >= 0),
  ADD COLUMN lifetime_merit integer NOT NULL DEFAULT 0 CHECK (lifetime_merit >= merit);

CREATE TABLE relic_depots (
  world_key text PRIMARY KEY,
  revision bigint NOT NULL DEFAULT 0,
  stock integer NOT NULL CHECK (stock BETWEEN 0 AND 2),
  guarded boolean NOT NULL,
  next_refill double precision NOT NULL
);
CREATE TABLE relic_cargo (
  id uuid PRIMARY KEY,
  world_key text NOT NULL REFERENCES relic_depots(world_key),
  revision integer NOT NULL,
  owner_id integer UNIQUE REFERENCES characters(id) ON DELETE SET NULL,
  faction text NOT NULL CHECK (faction IN ('stonewatch','tidebound')),
  x real NOT NULL, z real NOT NULL, expires double precision NOT NULL
);
CREATE INDEX relic_cargo_world ON relic_cargo(world_key);
CREATE TABLE relic_operations (
  id uuid PRIMARY KEY, world_key text NOT NULL REFERENCES relic_depots(world_key),
  revision bigint NOT NULL, cargo_id uuid, cargo_revision integer, notice text,
  settled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (world_key, revision), UNIQUE (cargo_id, cargo_revision)
);

-- 角色的物品、功勋和货物易手由调用方在同一条 SQL 中结算。回执丢失时沿用原操作号。
CREATE FUNCTION apply_relic_change(op uuid, change jsonb) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  depot text := change->>'key';
  expected bigint := (change->>'before')::bigint;
  cargo jsonb := change->'cargo';
BEGIN
  PERFORM 1 FROM relic_depots WHERE world_key = depot FOR UPDATE;
  IF EXISTS (SELECT 1 FROM relic_operations WHERE id = op) THEN RETURN false; END IF;
  UPDATE relic_depots SET revision = expected + 1, stock = (change->>'stock')::int,
    guarded = (change->>'guard')::boolean, next_refill = (change->>'nextRefill')::float8
    WHERE world_key = depot AND revision = expected;
  IF NOT FOUND THEN RAISE EXCEPTION '物资轮次不匹配' USING ERRCODE = 'PR001'; END IF;
  IF cargo IS NOT NULL THEN
    IF (change->>'remove')::boolean IS TRUE THEN
      DELETE FROM relic_cargo WHERE id = (cargo->>'id')::uuid AND world_key = depot AND revision = (cargo->>'revision')::int - 1;
      IF NOT FOUND THEN RAISE EXCEPTION '物资版本不匹配' USING ERRCODE = 'PR001'; END IF;
    ELSE
      INSERT INTO relic_cargo (id,world_key,revision,owner_id,faction,x,z,expires)
      VALUES ((cargo->>'id')::uuid,depot,(cargo->>'revision')::int,(cargo->>'owner')::int,cargo->>'faction',
        (cargo->>'x')::real,(cargo->>'z')::real,(cargo->>'expires')::float8)
      ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, owner_id = excluded.owner_id,
        faction = excluded.faction, x = excluded.x, z = excluded.z
      WHERE relic_cargo.world_key = depot AND relic_cargo.revision = excluded.revision - 1;
      IF NOT FOUND THEN RAISE EXCEPTION '物资版本不匹配' USING ERRCODE = 'PR001'; END IF;
    END IF;
  END IF;
  INSERT INTO relic_operations (id,world_key,revision,cargo_id,cargo_revision,notice) VALUES (op,depot,expected+1,(cargo->>'id')::uuid,(cargo->>'revision')::int,change->>'notice');
  RETURN true;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION '已有其他运输操作占用了角色或物资轮次' USING ERRCODE = 'PR001';
END;
$$;
