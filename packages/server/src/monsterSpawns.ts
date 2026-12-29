/** 怪物栖息地规划在 shared 中，服务端和客户端地图工作线程共用同一份规划结果。 */
export { MonsterHabitatPlanner, planMonsterSpawns } from '@mmo/shared';
export type { MonsterHabitat, MonsterSpawn, MonsterSpawnPlan } from '@mmo/shared';
