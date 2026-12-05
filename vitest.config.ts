import { defineConfig } from 'vitest/config';

// A zone east of UTC, so date arithmetic that leaks the local calendar day fails even on a UTC runner.
process.env.TZ = 'Asia/Tokyo';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
