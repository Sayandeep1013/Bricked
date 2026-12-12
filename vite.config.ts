import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** Fills in dist/sw.js: the list of files to cache and a hash of their contents as the version. */
function offline(): Plugin {
  let outDir = '';
  return {
    name: 'bricked-offline',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    // public/ is already copied to dist by now.
    writeBundle() {
      const files = readdirSync(outDir, { recursive: true, encoding: 'utf8' })
        .map((f) => f.replaceAll('\\', '/'))
        // .woff is only the fallback for browsers too old for service workers.
        .filter((f) => /\.\w+$/.test(f) && !/(^sw\.js|\.map|\.woff)$/.test(f))
        .sort();
      const path = join(outDir, 'sw.js');
      const sw = readFileSync(path, 'utf8');
      const hash = createHash('sha256').update(sw);
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
      const filled = sw
        .replace("const BUILD = 'dev';", `const BUILD = '${hash.digest('hex').slice(0, 12)}';`)
        .replace('const FILES = [];', `const FILES = ${JSON.stringify(files)};`);
      if (filled.includes("'dev'") || filled.includes('FILES = []')) this.error('public/sw.js: BUILD or FILES line not found');
      writeFileSync(path, filled);
    },
  };
}

export default defineConfig({
  // Relative URLs: the same build runs on GitHub Pages (/<repo>/) and inside the APK.
  base: './',
  plugins: [offline()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { host: true, port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 1000 },
  test: { include: ['tests/**/*.test.ts'] },
});
