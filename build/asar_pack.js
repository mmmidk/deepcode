import * as asar from '@electron/asar';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const SRC = process.env.DEEPCODE_ASAR_SRC || path.join(dir, 'asar_src');
const OUT = process.env.DEEPCODE_ASAR_OUT || path.join(dir, 'pack', 'app.asar');
const UNPACK = '**/@lydell/node-pty-win32-x64/**';

if (!fs.existsSync(path.join(SRC, 'package.json'))) {
  console.error('asar source not found: ' + SRC);
  console.error('set DEEPCODE_ASAR_SRC to a built app directory (package.json at its root)');
  process.exit(2);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const started = Date.now();
await asar.createPackageWithOptions(SRC, OUT, { unpack: UNPACK });
const size = fs.statSync(OUT).size;
let unpacked = 0;
if (fs.existsSync(OUT + '.unpacked')) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true })
    .reduce((n, e) => n + (e.isDirectory() ? walk(path.join(d, e.name)) : 1), 0);
  unpacked = walk(OUT + '.unpacked');
}
console.log('packed', OUT, size, 'bytes,', unpacked, 'unpacked files,', ((Date.now() - started) / 1000).toFixed(1) + 's');
