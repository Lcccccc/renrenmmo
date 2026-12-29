-- 并城登记：旧双村时代存下的角色统一迁入河谷中央归桥城·初火台。
-- 地面战利品和世界交互随布局 17 重新生成，不在这里覆盖。
LOCK TABLE characters IN SHARE ROW EXCLUSIVE MODE;
UPDATE characters SET x = 362.5, z = 362.5 WHERE x IS NOT NULL AND z IS NOT NULL;