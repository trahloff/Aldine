import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip, gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';

const pkg = createRequire(import.meta.url)('./package.json') as { version: string };

// AGPL section 13 obliges a network instance to offer its users the source of
// the version they are talking to, so the build stamps in what it was built
// from. Builds outside a git checkout (release tarball, Docker context without
// .git) fall back to the version alone rather than failing.
function gitRev(): string {
  if (process.env.ALDINE_BUILD_REV) return process.env.ALDINE_BUILD_REV;
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

// pdf.js loads CMaps at runtime to map CJK CID-font glyphs (the viewers pass
// cMapUrl/cMapPacked). Without these files reachable, every CJK character in
// the preview renders as blank space while Latin and math still work. The
// build ships them at <base>/cmaps/ — one level above the worker's assets/,
// which is where src/util/pdfjs.ts derives cMapUrl from. Dev needs nothing:
// Vite's workerSrc is the package's own build/ dir under /@fs, so ../cmaps/
// lands on the shipped pdfjs-dist cmaps directly.
function pdfjsCmaps(): Plugin {
  const cmapsDir = join(
    dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')),
    'cmaps',
  );
  return {
    name: 'pdfjs-cmaps-build',
    apply: 'build',
    generateBundle() {
      for (const f of readdirSync(cmapsDir)) {
        if (!f.endsWith('.bcmap')) continue;
        this.emitFile({ type: 'asset', fileName: `cmaps/${f}`, source: readFileSync(join(cmapsDir, f)) });
      }
    },
  };
}

// The onboarding tour loads only when it is offered or started, so its whole
// engine has to stay small enough not to be noticed: the build fails above
// the budget instead of letting it grow unseen.
const TOUR_CHUNK_BUDGET = 9 * 1024;
function tourBudget(): Plugin {
  return {
    name: 'tour-chunk-budget',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const out of Object.values(bundle)) {
        if (out.type !== 'chunk' || !out.facadeModuleId?.endsWith('/src/tour/Tour.tsx')) continue;
        const size = gzipSync(out.code).length;
        if (size > TOUR_CHUNK_BUDGET) this.error(`The tour's chunk is ${size} bytes gzipped, over its ${TOUR_CHUNK_BUDGET}-byte budget`);
        return;
      }
      this.error('The tour is no longer a chunk of its own: its budget cannot be checked');
    },
  };
}

// The server sends these copies to browsers that accept them (preCompressed in
// apps/server/src/app.ts), so an instance without a compressing proxy is fast
// too and nothing is compressed per request. It reads the written files,
// because later plugins may still change a chunk while the bundle is generated.
// index.html gets no copy: the server rewrites it before sending. Nor do the
// .ttf fonts: browsers take the .woff2 ones, which are compressed already.
const COMPRESSIBLE = /\.(js|mjs|css|svg|json|wasm)$/;
const COMPRESS_FROM_BYTES = 1024;
function precompress(): Plugin {
  return {
    name: 'precompress-build',
    apply: 'build',
    async writeBundle({ dir }) {
      const assets = join(dir!, 'assets');
      const names = (await readdir(assets)).filter((name) => COMPRESSIBLE.test(name));
      await Promise.all(names.map(async (name) => {
        const file = join(assets, name);
        const source = await readFile(file);
        if (source.length < COMPRESS_FROM_BYTES) return;
        const copies = {
          br: await promisify(brotliCompress)(source, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: source.length } }),
          gz: await promisify(gzip)(source, { level: 9 }),
        };
        for (const [ext, data] of Object.entries(copies)) {
          if (data.length < source.length) await writeFile(`${file}.${ext}`, data);
        }
      }));
    },
  };
}

export default defineConfig({
  // Relative base: chunk and asset URLs resolve from the loading script's own
  // URL, so one build serves at the root or under ALDINE_BASE_PATH. The server
  // pins index.html's own references to the base path when it serves it.
  base: './',
  define: {
    __ALDINE_VERSION__: JSON.stringify(pkg.version),
    __ALDINE_REV__: JSON.stringify(gitRev()),
  },
  plugins: [react(), pdfjsCmaps(), tourBudget(), precompress()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/plugins': 'http://localhost:3000',
      '/oauth/token': 'http://localhost:3000',
      '/oauth/register': 'http://localhost:3000',
      '/oauth/revoke': 'http://localhost:3000',
      '/.well-known': 'http://localhost:3000',
      '/saml': 'http://localhost:3000',
      '/collab': { target: 'ws://localhost:3000', ws: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 1600,
  },
});
