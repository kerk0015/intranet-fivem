import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/scripts/create-ceo.ts', 'src/scripts/openapi.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  sourcemap: true,
  clean: true,
  splitting: false,
  // Los paquetes del monorepo se distribuyen como TS: se empaquetan dentro del build.
  noExternal: [/^@intranet\//],
});
