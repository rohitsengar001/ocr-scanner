import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/client.ts', 'src/config.ts'],
  format: ['esm', 'cjs'],
  target: 'es2022',
  dts: true,
  // Separate files keep the "use client" directive out of the server entry.
  splitting: false,
});
