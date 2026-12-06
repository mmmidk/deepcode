import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(dir, '..');
const DIST = path.join(dir, 'dist');
const RELEASE = path.join(REPO, 'release');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i === -1 ? fallback : process.argv[i + 1];
}

function run(bin, args, opts = {}) {
  const r = spawnSync(bin, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${bin} exited ${r.status}`);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

async function main() {
  const only = arg('target');
  const { TARGETS, artifactName } = await import('./targets.mjs');
  const version = readJson(path.join(REPO, 'package.json')).version;
  const ids = only ? [only] : Object.keys(TARGETS).filter((id) => fs.existsSync(path.join(DIST, id)));
  if (!ids.length) {
    console.error('nothing to archive - run package-platform first');
    process.exit(2);
  }
  fs.mkdirSync(RELEASE, { recursive: true });
  const sevenZip = process.platform === 'win32'
    ? ['C:\\Program Files\\7-Zip\\7z.exe', '7z.exe', '7z'].find((bin) => bin.startsWith('C:') ? fs.existsSync(bin) : spawnSync('where', [bin]).status === 0)
    : null;
  for (const id of ids) {
    const target = TARGETS[id];
    const root = path.join(DIST, id);
    const out = path.join(RELEASE, artifactName(version, target));
    fs.rmSync(out, { force: true });
    if (target.platform === 'darwin') {
      run('ditto', ['-c', '-k', '--sequesterRsrc', root, out]);
    } else if (sevenZip) {
      run(sevenZip, ['a', '-tzip', '-mx=9', '-mmt=on', out, '.'], { cwd: root });
    } else {
      run('zip', ['-r', '-9', '-q', out, '.', '-x', '*.DS_Store'], { cwd: root });
    }
    const size = fs.statSync(out).size;
    console.log(`${path.basename(out)} ${size} bytes`);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
