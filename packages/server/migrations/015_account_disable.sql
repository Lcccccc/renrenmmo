ALTER TABLE accounts
  ADD COLUMN disabled_at timestamptz,
  ADD COLUMN disabled_reason text CHECK (char_length(disabled_reason) <= 200),
  ADD CONSTRAINT account_disable_reason CHECK (disabled_at IS NOT NULL OR disabled_reason IS NULL);
