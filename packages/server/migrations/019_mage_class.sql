ALTER TABLE characters
  ADD COLUMN class_id text NOT NULL DEFAULT 'adventurer' CHECK (class_id IN ('adventurer', 'mage')),
  ADD COLUMN mana integer NOT NULL DEFAULT 0 CHECK (mana >= 0);
