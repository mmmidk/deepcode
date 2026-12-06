import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(dir, '..');
const BASE = process.env.DEEPCODE_BASE ? path.resolve(process.env.DEEPCODE_BASE) : path.join(dir, 'base');

function readVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  return pkg.version;
}

function hasBase(root) {
  return fs.existsSync(path.join(root, 'resources', 'app.asar'));
}

function download(url, out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const part = out + '.part';
  const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const r = spawnSync(curl, ['-f', '-L', '--retry', '3', '--retry-delay', '2', '-o', part, url], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('download failed: ' + url);
  fs.renameSync(part, out);
}

function extract(archive, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const args = archive.endsWith('.zip')
    ? (process.platform === 'darwin' ? ['-x', '-k', archive, dest] : ['-xf', archive, '-C', dest])
    : ['-xzf', archive, '-C', dest];
  const bin = archive.endsWith('.zip') && process.platform === 'darwin' ? 'ditto' : 'tar';
  const r = spawnSync(bin, args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('extract failed: ' + archive);
}

function main() {
  if (hasBase(BASE)) {
    console.log('base present: ' + BASE);
    return;
  }
  const version = process.env.DEEPCODE_BASE_VERSION || readVersion();
  const explicit = process.env.DEEPCODE_BASE_ZIP;
  const cache = path.join(dir, 'cache');
  const zip = explicit ? path.resolve(explicit) : path.join(cache, `deepcode-${version}-win-x64.zip`);
  if (!fs.existsSync(zip)) {
    const url = `https://github.com/mmmidk/deepcode/releases/download/v${version}/deepcode-${version}-win-x64.zip`;
    console.log('downloading base ' + url);
    download(url, zip);
  }
  const stage = path.join(cache, 'base-stage');
  fs.rmSync(stage, { recursive: true, force: true });
  extract(zip, stage);
  const root = fs.existsSync(path.join(stage, 'resources'))
    ? stage
    : fs.readdirSync(stage, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(stage, e.name)).find(hasBase);
  if (!root) throw new Error('base archive has no resources/app.asar');
  fs.rmSync(BASE, { recursive: true, force: true });
  fs.mkdirSync(BASE, { recursive: true });
  for (const entry of ['resources', 'install.ps1']) {
    const from = path.join(root, entry);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(BASE, entry), { recursive: true });
  }
  fs.rmSync(stage, { recursive: true, force: true });
  console.log('base staged: ' + BASE);
}

main();
