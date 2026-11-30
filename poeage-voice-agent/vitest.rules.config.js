import { defineConfig } from 'vitest/config';

// Firestore / Storage security rules tests. Run through `npm run test:rules`,
// which starts the emulators first.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/rules/**/*.test.js'],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
