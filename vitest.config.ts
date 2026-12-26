import { defineConfig } from 'vitest/config';

// The hosts are tested as they are shipped, so the bundles are built first.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], globalSetup: 'tests/build.ts', testTimeout: 20000 } });
