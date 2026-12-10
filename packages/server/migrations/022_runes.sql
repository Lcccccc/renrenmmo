-- 符文袋：按「种类_档位」计数，不占背包格子。词条从此只来自符文，旧装备身上的词条可以拆进符文袋。
ALTER TABLE characters ADD COLUMN IF NOT EXISTS runes jsonb NOT NULL DEFAULT '{}'::jsonb;
