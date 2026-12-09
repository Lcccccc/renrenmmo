-- 巨龙改为固定钟点刷新：记录上次击败时间，启动时用它判断当前窗口是否已经被击败。
ALTER TABLE world_dragons ADD COLUMN defeated_at timestamptz;

-- 达标者的锻造材料随奖励凭据一起保存，断线后仍可补领。
ALTER TABLE dragon_rewards ADD COLUMN items jsonb NOT NULL DEFAULT '[]'::jsonb;
