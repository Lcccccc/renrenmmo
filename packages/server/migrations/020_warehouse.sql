-- 仓库基础 60 格，可用金币扩容到 120 格；默认值让旧存档自动获得 60 格。
ALTER TABLE characters
  ADD COLUMN warehouse_size integer NOT NULL DEFAULT 60 CHECK (warehouse_size BETWEEN 60 AND 120);
