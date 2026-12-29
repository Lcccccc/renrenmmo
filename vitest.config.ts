import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 根目录 test/ 存放临时验收脚本，单测只从各包的 test/ 目录收集。
    include: ['packages/*/test/**/*.test.ts'],
    environment: 'node',
    // 合入大量真实模型与迁移夹具后，并行读盘可能超过旧的默认 5 秒上限。
    testTimeout: 15_000,
  },
});
