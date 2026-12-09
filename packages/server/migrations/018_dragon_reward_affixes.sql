-- 巨龙装备词条与场次领奖凭据一起保存，重试和重连沿用击败时固定的结果。
ALTER TABLE dragon_rewards ADD COLUMN equipment_affixes jsonb NOT NULL DEFAULT '[]'::jsonb;
