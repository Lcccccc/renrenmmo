-- 密码与会话版本原子更新；旧 Redis 会话按版本 0 兼容，首次改密后自动失效。
ALTER TABLE accounts ADD COLUMN auth_version integer NOT NULL DEFAULT 0 CHECK (auth_version >= 0);
