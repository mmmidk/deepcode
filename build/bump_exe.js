'use strict';
// Stamps the version resource and icon into deepcode.exe.
//   DEEPCODE_EXE   path to the EXE            (default: <repo>/win-unpacked/deepcode.exe)
//   DEEPCODE_ICON  path to icon.ico           (default: <exe dir>/resources/icons/icon.ico)
//   DEEPCODE_VERSION override version string  (default: version from package.json)
const fs = require('fs');
const path = require('path');
const ResEdit = require('resedit');

const EXE = process.env.DEEPCODE_EXE || path.join(__dirname, '..', 'win-unpacked', 'deepcode.exe');
const TMP = EXE + '.new';
const ICO = process.env.DEEPCODE_ICON || path.join(path.dirname(EXE), 'resources', 'icons', 'icon.ico');
const VERSION = process.env.DEEPCODE_VERSION
  || JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;

if (!fs.existsSync(EXE)) {
  console.error('exe not found: ' + EXE);
  process.exit(2);
}
if (!fs.existsSync(ICO)) {
  console.error('icon not found: ' + ICO);
  process.exit(2);
}

const [MAJ, MIN, PAT] = VERSION.split('.').map((n) => parseInt(n, 10));
if (![MAJ, MIN, PAT].every(Number.isFinite)) {
  console.error('bad version: ' + VERSION);
  process.exit(2);
}

const data = fs.readFileSync(EXE);
const exe = ResEdit.NtExecutable.from(data, { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];

vi.setFileVersion(MAJ, MIN, PAT, 0);
vi.setProductVersion(MAJ, MIN, PAT, 0);
vi.removeStringValue({ lang: 1033, codepage: 1200 }, 'FileDescription');
vi.setStringValues({ lang: 1033, codepage: 1200 }, {
  FileDescription: 'deepcode',
  ProductName: 'deepcode',
  CompanyName: 'deepcode',
  LegalCopyright: 'MIT'
});
vi.outputToResourceEntries(res.entries);

const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(ICO));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  1033,
  iconFile.icons.map((i) => i.data)
);

res.outputResource(exe);
fs.writeFileSync(TMP, Buffer.from(exe.generate()));
fs.renameSync(TMP, EXE);
console.log('stamped', EXE, VERSION, 'icon', ICO);
