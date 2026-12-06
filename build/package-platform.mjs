import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { patchDesktop } from './patch-desktop.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(dir, '..');
const CACHE = path.join(dir, 'cache');
const WORK = path.join(dir, 'work');
const DIST = path.join(dir, 'dist');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i === -1 ? fallback : process.argv[i + 1];
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function run(bin, args, opts = {}) {
  const r = spawnSync(bin, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${bin} ${args.join(' ')} exited ${r.status}`);
}

function download(url, out) {
  if (fs.existsSync(out) && fs.statSync(out).size > 0) return out;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const part = out + '.part';
  fs.rmSync(part, { force: true });
  const r = spawnSync('curl', ['-f', '-L', '--retry', '3', '--retry-delay', '2', '-o', part, url], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('download failed: ' + url);
  fs.renameSync(part, out);
  return out;
}

function extract(archive, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  if (archive.endsWith('.zip')) {
    if (process.platform === 'darwin') run('ditto', ['-x', '-k', archive, dest]);
    else if (process.platform === 'linux') run('unzip', ['-q', archive, '-d', dest]);
    else run('tar', ['-xf', archive, '-C', dest]);
    return;
  }
  run('tar', ['-xzf', archive, '-C', dest]);
}

function findFile(root, name) {
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && entry.name === name) return full;
    }
  }
  return null;
}

function countFiles(root) {
  let n = 0;
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) stack.push(path.join(current, entry.name));
      else n++;
    }
  }
  return n;
}

function patchPtyImport(appDir) {
  const mainDir = path.join(appDir, 'out', 'main');
  if (!fs.existsSync(mainDir)) return;
  const from = 'await import(`@lydell/node-pty-win32-x64`)';
  const to = 'await import(`@lydell/node-pty-${process.platform}-${process.arch}`)';
  for (const entry of fs.readdirSync(mainDir)) {
    if (!entry.endsWith('.js')) continue;
    const file = path.join(mainDir, entry);
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes(from)) continue;
    fs.writeFileSync(file, text.split(from).join(to));
    console.log('patched pty resolution: ' + entry);
  }
}

function patchSecurity(appDir) {
  const from = path.join(REPO, 'src', 'main', 'security.js');
  const to = path.join(appDir, 'out', 'main', 'security.js');
  if (!fs.existsSync(from) || !fs.existsSync(to)) return;
  fs.copyFileSync(from, to);
  console.log('patched security sweep');
}

function patchMainGuard(appDir) {
  const outDir = path.join(appDir, 'out', 'main');
  const guard = path.join(REPO, 'src', 'main', 'main-guard.js');
  const entry = path.join(outDir, 'index.js');
  if (!fs.existsSync(guard) || !fs.existsSync(entry)) throw new Error('main guard staging failed');
  fs.copyFileSync(guard, path.join(outDir, 'main-guard.js'));
  const text = fs.readFileSync(entry, 'utf8');
  const header = 'import"./main-guard.js";';
  if (!text.startsWith(header)) fs.writeFileSync(entry, header + text);
  console.log('patched main guard');
}

function patchBridge(appDir) {
  const mainDir = path.join(appDir, 'out', 'main');
  const edits = [
    {
      label: 'socket guard',
      from: 'r.on(`connect`,async(e,t,n)=>{this.trackSocket(t);',
      to: 'r.on(`connect`,async(e,t,n)=>{this.trackSocket(t);t.on(`error`,()=>t.destroy());',
    },
    {
      label: 'dial report hook',
      from: 'activeSockets=new Set;get url(){',
      to: 'activeSockets=new Set;onDialFailure=null;lastDialFailureAt=0;reportDialFailure(e){let t=Date.now();if(t-this.lastDialFailureAt<15e3)return;let n=String(e?.message||e||``);if(n.includes(`SOCKS5 connect failed with code`)||n.includes(`auth method rejected`)||n.includes(`Target hostname too long`)||n.includes(`Unsupported SOCKS5 address type`))return;this.lastDialFailureAt=t;try{this.onDialFailure?.()}catch{}}get url(){',
    },
    {
      label: 'connect report',
      from: '}catch{t.write(`HTTP/1.1 502 Bad Gateway\\r\n\\r\n`),t.destroy()}',
      to: '}catch(x){this.reportDialFailure(x),t.write(`HTTP/1.1 502 Bad Gateway\\r\n\\r\n`),t.destroy()}',
    },
    {
      label: 'request report',
      from: '}catch(e){t.headersSent||t.writeHead(502),t.end(e?.message||`SOCKS5 bridge error`)}',
      to: '}catch(e){this.reportDialFailure(e),t.headersSent||t.writeHead(502),t.end(e?.message||`SOCKS5 bridge error`)}',
    },
    {
      label: 'rotation hook',
      from: 'this.bridge=new jv,this.ipStartTimestamp',
      to: 'this.bridge=new jv,this.bridge.onDialFailure=()=>{this.rotateNow(`bridge-failure`).catch(()=>{})},this.ipStartTimestamp',
    },
  ];
  let hits = 0;
  for (const entry of fs.readdirSync(mainDir)) {
    if (!entry.endsWith('.js')) continue;
    const file = path.join(mainDir, entry);
    let text = fs.readFileSync(file, 'utf8');
    let touched = 0;
    for (const edit of edits) {
      if (text.includes(edit.to)) {
        touched += 1;
        continue;
      }
      const count = text.split(edit.from).length - 1;
      if (count === 0) continue;
      if (count > 1) throw new Error(`bridge patch anchor is not unique: ${edit.label} (${count})`);
      text = text.split(edit.from).join(edit.to);
      touched += 1;
    }
    if (!touched) continue;
    if (touched !== edits.length) throw new Error(`bridge patch incomplete in ${entry}: ${touched}/${edits.length}`);
    fs.writeFileSync(file, text);
    hits += 1;
    console.log('patched bridge: ' + entry);
  }
  if (hits !== 1) throw new Error(`bridge patch expected 1 file, got ${hits}`);
}

function patchUpdater(appDir) {
  const mainDir = path.join(appDir, 'out', 'main');
  const from = path.join(REPO, 'src', 'main', 'updater.js');
  const to = path.join(mainDir, 'updater.js');
  if (!fs.existsSync(from)) throw new Error('updater source missing');
  if (!fs.existsSync(to)) throw new Error('updater chunk missing from base asar');
  fs.copyFileSync(from, to);
  console.log('patched updater');
}

function patchContacts(appDir) {
  const assetDir = path.join(appDir, 'out', 'renderer', 'assets');
  if (!fs.existsSync(assetDir)) return;
  const edits = [
    {
      label: 'error footer label',
      from: '"error.page.report.github":`on GitHub`',
      to: '"error.page.report.github":`on Discord`',
    },
    {
      label: 'error footer target',
      from: 'g.$$click=()=>t.openExternal(`https://github.com/mmmidk/deepcode`)',
      to: 'g.$$click=()=>t.openExternal(`https://discord.gg/BZwABW3PA`)',
    },
  ];
  let hits = 0;
  for (const entry of fs.readdirSync(assetDir)) {
    if (!entry.startsWith('main-') || !entry.endsWith('.js')) continue;
    const file = path.join(assetDir, entry);
    let text = fs.readFileSync(file, 'utf8');
    let touched = 0;
    for (const edit of edits) {
      if (text.includes(edit.to)) {
        touched += 1;
        continue;
      }
      const count = text.split(edit.from).length - 1;
      if (count === 0) continue;
      if (count > 1) throw new Error(`contact anchor is not unique: ${edit.label} (${count})`);
      text = text.split(edit.from).join(edit.to);
      touched += 1;
    }
    if (!touched) continue;
    if (touched !== edits.length) throw new Error(`contact patch incomplete in ${entry}: ${touched}/${edits.length}`);
    fs.writeFileSync(file, text);
    hits += 1;
    console.log('patched contacts: ' + entry);
  }
  if (hits !== 1) throw new Error(`contact patch expected 1 file, got ${hits}`);
}

function patchVersion(appDir, version) {
  const file = path.join(appDir, 'package.json');
  const meta = readJson(file);
  if (meta.version === version) return;
  meta.version = version;
  fs.writeFileSync(file, JSON.stringify(meta, null, 2) + '\n');
  console.log('patched version: ' + version);
}

async function stageApp(base, target, work, pkg) {
  const appDir = path.join(work, 'app');
  fs.rmSync(appDir, { recursive: true, force: true });
  const asar = await import('@electron/asar');
  asar.extractAll(path.join(base, 'resources', 'app.asar'), appDir);
  patchVersion(appDir, pkg.version);
  patchPtyImport(appDir);
  patchSecurity(appDir);
  patchMainGuard(appDir);
  patchUpdater(appDir);
  patchBridge(appDir);
  patchContacts(appDir);
  patchDesktop(appDir);
  const lydell = path.join(appDir, 'node_modules', '@lydell');
  if (fs.existsSync(lydell)) {
    for (const entry of fs.readdirSync(lydell)) {
      if (entry.startsWith('node-pty-')) fs.rmSync(path.join(lydell, entry), { recursive: true, force: true });
    }
  }
  const ptyName = target.ptyPackage.split('/').pop();
  const ptySlug = ptyName;
  const ptyUrl = `https://registry.npmjs.org/${target.ptyPackage}/-/${ptySlug}-${pkg.ptyVersion}.tgz`;
  const ptyTgz = download(ptyUrl, path.join(CACHE, `${ptySlug}-${pkg.ptyVersion}.tgz`));
  const ptyStage = path.join(work, 'pty');
  extract(ptyTgz, ptyStage);
  const ptyRoot = path.join(ptyStage, 'package');
  if (!fs.existsSync(ptyRoot)) throw new Error('pty package layout unexpected');
  const ptyDest = path.join(lydell, ptyName);
  fs.mkdirSync(path.dirname(ptyDest), { recursive: true });
  fs.cpSync(ptyRoot, ptyDest, { recursive: true });
  return appDir;
}

function stageSidecar(target, work, pkg) {
  const url = `https://github.com/anomalyco/opencode/releases/download/${pkg.sidecarTag}/${target.sidecarAsset}`;
  const archive = download(url, path.join(CACHE, target.sidecarAsset));
  const raw = path.join(work, 'sidecar-raw');
  extract(archive, raw);
  const lookup = target.platform === 'win32' ? 'opencode.exe' : 'opencode';
  const found = findFile(raw, lookup);
  if (!found) throw new Error(`no ${lookup} inside ${target.sidecarAsset}`);
  const dest = path.join(work, 'sidecar', target.sidecarName);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(found, dest);
  if (target.platform !== 'win32') fs.chmodSync(dest, 0o755);
  fs.writeFileSync(path.join(work, 'sidecar', 'opencode-cli.version'), pkg.sidecarVersion);
  return path.join(work, 'sidecar');
}

async function packAsar(appDir, outFile) {
  const asar = await import('@electron/asar');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  await asar.createPackageWithOptions(appDir, outFile, { unpack: '**/@lydell/node-pty-*/**' });
  return fs.statSync(outFile).size;
}

function copySharedResources(base, resourcesDir) {
  fs.mkdirSync(resourcesDir, { recursive: true });
  for (const dirName of ['skills', 'agents', 'icons']) {
    const from = path.join(base, 'resources', dirName);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(resourcesDir, dirName), { recursive: true });
  }
  const agentsMd = path.join(base, 'resources', 'default-agents.md');
  if (fs.existsSync(agentsMd)) fs.copyFileSync(agentsMd, path.join(resourcesDir, 'default-agents.md'));
}

function patchPlist(file, product) {
  let text = fs.readFileSync(file, 'utf8');
  const replace = (key, value) => {
    const re = new RegExp(`(<key>${key}</key>\\s*<string>)([^<]*)(</string>)`);
    if (re.test(text)) text = text.replace(re, `$1${value}$3`);
    else text = text.replace('</dict>', `<key>${key}</key>\n\t<string>${value}</string>\n</dict>`);
  };
  replace('CFBundleExecutable', product.binaryName);
  replace('CFBundleName', product.appName);
  replace('CFBundleDisplayName', product.appName);
  replace('CFBundleIdentifier', product.appId);
  replace('CFBundleIconFile', product.icnsName.replace(/\.icns$/, ''));
  replace('CFBundleShortVersionString', product.version);
  replace('CFBundleVersion', product.version);
  fs.writeFileSync(file, text);
}

async function writeIcns(pngPath, outFile) {
  const mod = await import('png2icons');
  const png2icons = mod.default ?? mod;
  const icns = png2icons.createICNS(fs.readFileSync(pngPath), png2icons.BILINEAR, 0);
  if (!icns) throw new Error('icns encode failed');
  fs.writeFileSync(outFile, icns);
}

function writeLinuxDesktop(root, product, iconName) {
  const entry = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=deepcode',
    'GenericName=Coding agent',
    'Comment=Desktop coding agent',
    `Exec=${product.binaryName} %U`,
    `Icon=${iconName}`,
    'Terminal=false',
    'Categories=Development;IDE;',
    'StartupWMClass=deepcode',
    'MimeType=x-scheme-handler/oc;',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(root, 'deepcode.desktop'), entry);
}

async function build(target, pkg, base) {
  const work = path.join(WORK, target.id);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  console.log(`[${target.id}] staging app tree`);
  const appDir = await stageApp(base, target, work, pkg);
  console.log(`[${target.id}] staging sidecar`);
  const sidecarDir = stageSidecar(target, work, pkg);
  const asarPath = path.join(work, 'app.asar');
  const asarSize = await packAsar(appDir, asarPath);
  console.log(`[${target.id}] asar ${asarSize} bytes`);
  const electronZip = download(
    `https://github.com/electron/electron/releases/download/v${pkg.electronVersion}/electron-v${pkg.electronVersion}-${target.electronKey}.zip`,
    path.join(CACHE, `electron-v${pkg.electronVersion}-${target.electronKey}.zip`)
  );
  const runtime = path.join(work, 'runtime');
  extract(electronZip, runtime);

  const outRoot = path.join(DIST, target.id);
  fs.rmSync(outRoot, { recursive: true, force: true });
  fs.mkdirSync(outRoot, { recursive: true });

  const product = {
    appName: 'deepcode',
    appId: 'dev.deepcode.desktop',
    binaryName: target.platform === 'win32' ? 'deepcode.exe' : 'deepcode',
    icnsName: 'deepcode.icns',
    version: pkg.version,
  };

  if (target.platform === 'win32') {
    fs.cpSync(runtime, outRoot, { recursive: true });
    const exe = path.join(outRoot, 'electron.exe');
    if (fs.existsSync(exe)) fs.renameSync(exe, path.join(outRoot, product.binaryName));
    fs.rmSync(path.join(outRoot, 'resources', 'default_app.asar'), { force: true });
    const resources = path.join(outRoot, 'resources');
    fs.copyFileSync(asarPath, path.join(resources, 'app.asar'));
    fs.cpSync(asarPath + '.unpacked', path.join(resources, 'app.asar.unpacked'), { recursive: true });
    copySharedResources(base, resources);
    for (const file of fs.readdirSync(sidecarDir)) fs.copyFileSync(path.join(sidecarDir, file), path.join(resources, file));
    const installer = path.join(base, 'install.ps1');
    if (fs.existsSync(installer)) fs.copyFileSync(installer, path.join(outRoot, 'install.ps1'));
    run(process.execPath, [path.join(dir, 'bump_exe.js')], {
      env: {
        ...process.env,
        DEEPCODE_EXE: path.join(outRoot, product.binaryName),
        DEEPCODE_ICON: path.join(resources, 'icons', 'icon.ico'),
        DEEPCODE_VERSION: pkg.version,
      },
    });
  } else if (target.platform === 'linux') {
    fs.cpSync(runtime, outRoot, { recursive: true });
    const bin = path.join(outRoot, 'electron');
    if (fs.existsSync(bin)) fs.renameSync(bin, path.join(outRoot, product.binaryName));
    fs.chmodSync(path.join(outRoot, product.binaryName), 0o755);
    const sandbox = path.join(outRoot, 'chrome-sandbox');
    if (fs.existsSync(sandbox)) fs.chmodSync(sandbox, 0o4755);
    fs.rmSync(path.join(outRoot, 'resources', 'default_app.asar'), { force: true });
    const resources = path.join(outRoot, 'resources');
    fs.copyFileSync(asarPath, path.join(resources, 'app.asar'));
    fs.cpSync(asarPath + '.unpacked', path.join(resources, 'app.asar.unpacked'), { recursive: true });
    copySharedResources(base, resources);
    for (const file of fs.readdirSync(sidecarDir)) fs.copyFileSync(path.join(sidecarDir, file), path.join(resources, file));
    const iconSrc = path.join(resources, 'icons', 'icon.png');
    if (fs.existsSync(iconSrc)) fs.copyFileSync(iconSrc, path.join(outRoot, 'deepcode.png'));
    writeLinuxDesktop(outRoot, product, 'deepcode');
    const installer = path.join(dir, 'install.sh');
    if (fs.existsSync(installer)) {
      fs.copyFileSync(installer, path.join(outRoot, 'install.sh'));
      fs.chmodSync(path.join(outRoot, 'install.sh'), 0o755);
    }
  } else {
    const appBundleSrc = path.join(runtime, 'Electron.app');
    if (!fs.existsSync(appBundleSrc)) throw new Error('electron darwin layout unexpected');
    const bundle = path.join(outRoot, 'deepcode.app');
    fs.cpSync(appBundleSrc, bundle, { recursive: true, verbatimSymlinks: true });
    const macOsDir = path.join(bundle, 'Contents', 'MacOS');
    fs.renameSync(path.join(macOsDir, 'Electron'), path.join(macOsDir, product.binaryName));
    const resources = path.join(bundle, 'Contents', 'Resources');
    for (const file of fs.readdirSync(sidecarDir)) fs.copyFileSync(path.join(sidecarDir, file), path.join(resources, file));
    fs.chmodSync(path.join(resources, 'opencode-cli'), 0o755);
    fs.copyFileSync(asarPath, path.join(resources, 'app.asar'));
    fs.cpSync(asarPath + '.unpacked', path.join(resources, 'app.asar.unpacked'), { recursive: true });
    copySharedResources(base, resources);
    const iconSrc = path.join(resources, 'icons', 'icon.png');
    if (fs.existsSync(iconSrc)) await writeIcns(iconSrc, path.join(resources, product.icnsName));
    fs.rmSync(path.join(resources, 'electron.icns'), { force: true });
    patchPlist(path.join(bundle, 'Contents', 'Info.plist'), product);
    const installer = path.join(dir, 'install.sh');
    if (fs.existsSync(installer)) {
      fs.copyFileSync(installer, path.join(outRoot, 'install.sh'));
      fs.chmodSync(path.join(outRoot, 'install.sh'), 0o755);
    }
  }

  const files = countFiles(outRoot);
  console.log(`[${target.id}] tree ready: ${outRoot} (${files} files, asar ${asarSize} bytes)`);
  return outRoot;
}

async function main() {
  const id = arg('target');
  if (!id) {
    console.error('usage: node build/package-platform.mjs --target <' + Object.keys((await import('./targets.mjs')).TARGETS).join('|') + '>');
    process.exit(2);
  }
  const { resolveTarget, ELECTRON_VERSION, SIDECAR_TAG, SIDECAR_VERSION, PTY_VERSION } = await import('./targets.mjs');
  const target = resolveTarget(id);
  if (target.platform === 'darwin' && process.platform !== 'darwin') {
    console.error('darwin targets must be built on macOS');
    process.exit(3);
  }
  const pkg = {
    version: readJson(path.join(REPO, 'package.json')).version,
    electronVersion: ELECTRON_VERSION,
    sidecarTag: SIDECAR_TAG,
    sidecarVersion: SIDECAR_VERSION,
    ptyVersion: PTY_VERSION,
  };
  const base = process.env.DEEPCODE_BASE ? path.resolve(process.env.DEEPCODE_BASE) : path.join(dir, 'base');
  if (!fs.existsSync(path.join(base, 'resources', 'app.asar'))) {
    console.error('base app.asar missing at ' + base + ' - run node build/fetch-base.mjs first');
    process.exit(4);
  }
  await build(target, pkg, base);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
