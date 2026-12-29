// The demo project ships its own tests (node --test); they are not CodeRoof's tests.
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, 'demo/**', 'environment/**'], // the practice tasks fail on purpose until an agent solves them
  },
});
