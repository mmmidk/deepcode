'use strict';
// Packs an app directory into app.asar.
//   DEEPCODE_ASAR_SRC  directory to pack   (default: <repo>/build/asar_src)
//   DEEPCODE_ASAR_OUT  output asar path    (default: <repo>/build/pack/app.asar)
const path = require('path');
const fs = require('fs');
const asar = require('@electron/asar');

const SRC = process.env.DEEPCODE_ASAR_SRC || path.join(__dirname, 'asar_src');
const OUT = process.env.DEEPCODE_ASAR_OUT || path.join(__dirname, 'pack', 'app.asar');

// node-pty ships native .node/.exe files that must stay outside the archive.
const UNPACK = '**/@lydell/node-pty-win32-x64/**';

if (!fs.existsSync(path.join(SRC, 'package.json'))) {
  console.error('asar source not found: ' + SRC);
  console.error('set DEEPCODE_ASAR_SRC to a built app directory (package.json at its root)');
  process.exit(2);
}

(async () => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const started = Date.now();
  await asar.createPackageWithOptions(SRC, OUT, { unpack: UNPACK });
  const size = fs.statSync(OUT).size;
  let unpacked = 0;
  if (fs.existsSync(OUT + '.unpacked')) {
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
      .reduce((n, e) => n + (e.isDirectory() ? walk(path.join(dir, e.name)) : 1), 0);
    unpacked = walk(OUT + '.unpacked');
  }
  console.log('packed', OUT, size, 'bytes,', unpacked, 'unpacked files,', ((Date.now() - started) / 1000).toFixed(1) + 's');
})();
