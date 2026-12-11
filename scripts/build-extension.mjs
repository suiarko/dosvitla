import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT = process.cwd();
const EXT_DIR = path.join(ROOT, 'extension');
const OUT_DIR = path.join(ROOT, 'dist-extension');
const RELEASE_DIR = path.join(ROOT, 'release');

async function buildExtension() {
  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(path.join(OUT_DIR, 'icons'), { recursive: true });

  // Copy static assets (manifest, icons, popup HTML & CSS)
  await fs.copyFile(
    path.join(EXT_DIR, 'public/manifest.json'),
    path.join(OUT_DIR, 'manifest.json'),
  );
  await fs.copyFile(
    path.join(EXT_DIR, 'popup.html'),
    path.join(OUT_DIR, 'popup.html'),
  );
  await fs.copyFile(
    path.join(EXT_DIR, 'src/popup.css'),
    path.join(OUT_DIR, 'popup.css'),
  );

  for (const size of ['16', '32', '48', '128']) {
    await fs.copyFile(
      path.join(EXT_DIR, `public/icons/icon-${size}.png`),
      path.join(OUT_DIR, `icons/icon-${size}.png`),
    );
  }

  // Bundle Manifest V3 service worker (ESM)
  await build({
    entryPoints: [path.join(EXT_DIR, 'src/background.ts')],
    outfile: path.join(OUT_DIR, 'background.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'chrome120',
    sourcemap: false,
    minify: true,
  });

  // Bundle Popup React UI (ESM)
  await build({
    entryPoints: [path.join(EXT_DIR, 'src/popup.tsx')],
    outfile: path.join(OUT_DIR, 'popup.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'chrome120',
    jsx: 'automatic',
    sourcemap: false,
    minify: true,
  });

  console.log('[build-extension] Built dist-extension/ (ready for Chrome Load Unpacked & Web Store ZIP)');

  if (process.argv.includes('--zip')) {
    const manifestRaw = await fs.readFile(path.join(OUT_DIR, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw);
    const version = manifest.version ?? '0.0.0';
    await fs.mkdir(RELEASE_DIR, { recursive: true });
    const zipName = `DoSvitla-extension-${version}.zip`;
    const zipPath = path.join(RELEASE_DIR, zipName);
    await fs.rm(zipPath, { force: true });
    execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: OUT_DIR });
    console.log(`[build-extension] Packaged release/${zipName}`);
  }
}

buildExtension().catch((err) => {
  console.error(err);
  process.exit(1);
});
