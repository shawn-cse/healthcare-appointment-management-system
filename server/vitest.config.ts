import path from 'node:path';
import { defineConfig } from 'vitest/config';

const testDbUrl = `file:${path.resolve(__dirname, 'data', 'vitest_suite.db').replace(/\\/g, '/')}`;

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
    env: {
      DATABASE_URL: testDbUrl,
    },
  },
});
