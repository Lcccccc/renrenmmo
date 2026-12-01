ALTER TABLE characters
  ADD COLUMN xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0 AND xp <= 43700),
  ADD COLUMN quests jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(quests) = 'object');

-- v0.6.0 用主线与委托替代旧远征。旧角色保留角色、位置和物品，只重置任务进度。
UPDATE characters SET expedition = '{}'::jsonb;

-- 掉落自身保存开放与失效时间。这样重启不会重新计算独享窗口，
-- 首领奖励也能使用更长的私有时间而不依赖进程内计时。
ALTER TABLE pvp_drops
  ADD COLUMN public_at timestamptz,
  ADD COLUMN expires_at timestamptz;

UPDATE pvp_drops
SET public_at = settled_at + interval '30 seconds',
    expires_at = settled_at + interval '60 seconds';

ALTER TABLE pvp_drops
  ALTER COLUMN public_at SET NOT NULL,
  ALTER COLUMN expires_at SET NOT NULL;

DROP INDEX pvp_drops_settled_at;
CREATE INDEX pvp_drops_expires_at ON pvp_drops (expires_at);
