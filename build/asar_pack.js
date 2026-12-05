'use strict';
const path = require('path');
const fs = require('fs');
const asar = require(path.join(__dirname, 'node_modules', '@electron', 'asar', 'lib', 'asar.js'));

const SRC = path.join(__dirname, 'asar_src');
const DIR = path.join(__dirname, 'pack');
const OUT = path.join(DIR, 'app.asar');

// node-pty ships native .node/.exe that must stay outside the archive, same 18
// entries the original build unpacked.
const UNPACK = '**/@lydell/node-pty-win32-x64/**';

(async () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  const t = Date.now();
  await asar.createPackageWithOptions(SRC, OUT, { unpack: UNPACK });
  const st = fs.statSync(OUT);
  let unpacked = 0;
  if (fs.existsSync(OUT + '.unpacked')) {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true })
      .reduce((n, e) => n + (e.isDirectory() ? walk(path.join(d, e.name)) : 1), 0);
    unpacked = walk(OUT + '.unpacked');
  }
  console.log('packed', st.size, 'bytes,', unpacked, 'unpacked files,', ((Date.now() - t) / 1000).toFixed(1) + 's');
})();
