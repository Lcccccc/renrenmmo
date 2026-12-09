-- 装备随机词条：装备位词条单独一列，背包格子的词条随 bag_slots 的 JSON 一起保存。
ALTER TABLE characters ADD COLUMN equipment_affixes jsonb
  CHECK (equipment_affixes IS NULL OR jsonb_typeof(equipment_affixes) = 'object');

-- 掉在地上的装备也要带着词条，重启后恢复时不能丢。
ALTER TABLE pvp_drops ADD COLUMN affixes jsonb;
