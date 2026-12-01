import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const fixtureRoot = fileURLToPath(new URL('./', import.meta.url));

export default defineConfig({
  root: fixtureRoot,
  build: {
    outDir: '../dist-native-test',
    emptyOutDir: true,
  },
  clearScreen: false,
});
