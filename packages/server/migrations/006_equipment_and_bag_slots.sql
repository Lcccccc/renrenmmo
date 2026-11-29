-- NULL 表示该角色仍使用旧版数量存档。首次进入世界时按物品堆叠规则展开，在下次存档一起写入。
ALTER TABLE characters
  ADD COLUMN bag_slots jsonb CHECK (jsonb_typeof(bag_slots) = 'array' AND jsonb_array_length(bag_slots) <= 40),
  ADD COLUMN equipment jsonb CHECK (jsonb_typeof(equipment) = 'object');
