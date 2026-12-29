-- 扩展天赋路线到每个职业 4 条，并把天赋版本上限从 29 提到 1023。
-- 30 级满级共 40 点天赋点，单次请求版本号可能超过 29。
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'characters'::regclass AND contype = 'c'
      AND conname <> 'character_talent_state'
      AND (pg_get_constraintdef(oid) ILIKE '%talent_spec%' OR pg_get_constraintdef(oid) ILIKE '%talent_revision%')
  LOOP
    EXECUTE format('ALTER TABLE characters DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE characters
  ADD CONSTRAINT characters_talent_spec_check CHECK (talent_spec IN (
    'protection', 'fury', 'vanguard', 'warlord',
    'guardian', 'crusader', 'oathkeeper', 'inquisitor',
    'fire', 'frost', 'arcane', 'storm',
    'marksman', 'skirmisher', 'stalker', 'barrage'
  )),
  ADD CONSTRAINT characters_talent_revision_check CHECK (talent_revision BETWEEN 0 AND 1023);
