import { defineVitestProject } from '@nuxt/test-utils/config'
import { configDefaults, defineConfig } from 'vitest/config'

const SOURCE_DIRS = '{app,server,shared}'

// https://vitest.dev/config/
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: [`${SOURCE_DIRS}/**/__tests__/**/*.test.ts`],
          exclude: [
            ...configDefaults.exclude,
            `${SOURCE_DIRS}/**/__tests__/**/*.{nuxt,e2e}.test.ts`,
          ],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'e2e',
          include: [`${SOURCE_DIRS}/**/__tests__/**/*.e2e.test.ts`],
          environment: 'node',
        },
      },
      // https://nuxt.com/docs/getting-started/testing
      await defineVitestProject({
        test: {
          name: 'nuxt',
          include: [`${SOURCE_DIRS}/**/__tests__/**/*.nuxt.test.ts`],
          environment: 'nuxt',
        },
      }),
    ],
  },
})
