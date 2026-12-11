-- 组队掉落落地后的达标者名单、对外公开时间与归属人独占窗口随掉落一起保存。
-- 只存距结算时刻的毫秒数，重启后按剩余时间恢复，不重新抽归属人。
ALTER TABLE pvp_drops ADD COLUMN party jsonb;
