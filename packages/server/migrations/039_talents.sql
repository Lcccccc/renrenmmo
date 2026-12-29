-- 升级点改为天赋点：角色选择成长路线后，把天赋点投入所属路线。
-- 旧的永久属性列保留但不再写入，角色属性由职业成长和天赋自动推导。
ALTER TABLE characters
  ADD COLUMN talent_spec text CHECK (talent_spec IN ('protection', 'fury', 'guardian', 'crusader', 'fire', 'frost', 'marksman', 'skirmisher')),
  ADD COLUMN talent_investment jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(talent_investment) = 'object'),
  ADD COLUMN talent_revision smallint NOT NULL DEFAULT 0 CHECK (talent_revision BETWEEN 0 AND 29),
  ADD CONSTRAINT character_talent_state CHECK (
    (talent_revision > 0 OR (talent_spec IS NULL AND talent_investment = '{}'::jsonb))
    AND (talent_spec IS NOT NULL OR talent_investment = '{}'::jsonb)
    AND (NOT profession_pending OR (talent_revision = 0 AND talent_spec IS NULL))
  );