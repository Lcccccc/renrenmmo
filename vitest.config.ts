import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 根目录 test/ 存放临时验收脚本，单测只从各包的 test/ 目录收集。
    include: ['packages/*/test/**/*.test.ts'],
    environment: 'node',
    // 合入大量真实模型与迁移夹具后，并行读盘和重型规划测试需要更宽松的兜底时限。
    testTimeout: 60_000,
  },
});
