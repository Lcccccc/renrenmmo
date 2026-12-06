ALTER TABLE characters DROP CONSTRAINT IF EXISTS characters_xp_check;
ALTER TABLE characters ADD CONSTRAINT characters_xp_check CHECK (xp >= 0 AND xp <= 95700);
