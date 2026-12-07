import { SERVER_PORT } from '@mmo/shared';

export interface Config {
  port: number;
  /** 监听的地址。不设置时监听所有网卡。 */
  host: string | undefined;
  /** 构建好的客户端所在的目录。设置后服务器同时提供页面，不设置时只提供接口。 */
  staticDir: string | undefined;
  /** 仅本机运维命令使用的 Unix 套接字；开发环境不配置时不开放。 */
  adminSocket: string | undefined;
  mapSeed: number;
  maxPlayers: number;
  pathWorkers: number;
  syncWorker: boolean;
  databaseUrl: string;
  redisUrl: string;
}

/** 读取配置。本地开发时先加载 packages/server/.env，已经存在的环境变量优先。 */
export function loadConfig(): Config {
  try {
    process.loadEnvFile(new URL('../.env', import.meta.url));
  } catch (err) {
    // 没有 .env 是正常情况（比如线上直接用环境变量），其他错误要报出来。
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  return {
    port: Number(process.env.PORT) || SERVER_PORT,
    host: process.env.HOST || undefined,
    staticDir: process.env.STATIC_DIR || undefined,
    adminSocket: process.env.RENRENMMO_ADMIN_SOCKET || undefined,
    mapSeed: Number(process.env.MAP_SEED) || 20261127,
    maxPlayers: Number(process.env.MAX_PLAYERS) || 2000,
    pathWorkers: workerCount('PATH_WORKERS', 2, 8),
    syncWorker: workerCount('SYNC_WORKER', 1, 1) === 1,
    databaseUrl: required('DATABASE_URL'),
    redisUrl: required('REDIS_URL'),
  };
}

function workerCount(name: string, fallback: number, max: number): number {
  if (process.env[name] === undefined) return fallback;
  const n = Number(process.env[name]);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`${name} 必须是 0 到 ${max} 的整数`);
  return n;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`缺少环境变量 ${name}。请参考 packages/server/.env.example 创建 packages/server/.env。`);
  }
  return value;
}
