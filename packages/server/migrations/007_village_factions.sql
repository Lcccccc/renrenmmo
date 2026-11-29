ALTER TABLE characters ADD COLUMN faction text CHECK (faction IN ('stonewatch', 'tidebound'));

-- 旧阵营同时标识出生村和模型系列。分别保存两者，原地转换，不重新出生。
UPDATE characters
SET faction = CASE appearance->>'faction'
                WHEN 'male' THEN 'stonewatch'
                WHEN 'female' THEN 'tidebound'
              END,
    appearance = (appearance - 'faction') || jsonb_build_object('model', appearance->'faction')
WHERE appearance IS NOT NULL;

-- 未建角时两者都为空；只有一次完整的建角操作才能确定归属。
ALTER TABLE characters ADD CONSTRAINT character_profile_complete
  CHECK ((faction IS NULL) = (appearance IS NULL));
