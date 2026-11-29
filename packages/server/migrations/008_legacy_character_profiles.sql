-- 旧服把 appearance.faction 同时当作阵营和模型。回退时用出生村映射敌我，
-- 新服仍从独立的 faction 列和 appearance.model 读取角色的真实选择。
CREATE FUNCTION sync_legacy_character_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.faction IS NULL THEN
    -- 旧服建角只写 appearance，同一次写入中补齐新版存档。
    NEW.faction := CASE NEW.appearance->>'faction'
                     WHEN 'male' THEN 'stonewatch'
                     WHEN 'female' THEN 'tidebound'
                   END;
    NEW.appearance := NEW.appearance || jsonb_build_object('model', NEW.appearance->'faction');
  ELSE
    NEW.appearance := NEW.appearance || jsonb_build_object('faction', CASE NEW.faction
      WHEN 'stonewatch' THEN 'male'
      WHEN 'tidebound' THEN 'female'
    END);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER sync_legacy_character_profile
  BEFORE INSERT OR UPDATE OF faction, appearance ON characters
  FOR EACH ROW WHEN (NEW.appearance IS NOT NULL)
  EXECUTE FUNCTION sync_legacy_character_profile();

-- 让已经过 007 的存档也走同一套映射，保留原来的造型、位置和存档时间。
UPDATE characters SET appearance = appearance WHERE appearance IS NOT NULL;
