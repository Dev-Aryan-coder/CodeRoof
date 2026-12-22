// The demo project ships its own tests (node --test); they are not CodeRoof's tests.
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, 'demo/**'],
  },
});
