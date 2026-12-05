'use strict';
const fs = require('fs');
const path = require('path');
const ResEdit = require('resedit');

const BASE = 'C:/Users/silka/AppData/Local/Temp/opencode/deepcode_work/win-unpacked';
const DST = path.join(BASE, 'deepcode.exe');
const TMP = path.join(BASE, 'deepcode.exe.new');
const ICO = path.join(BASE, 'resources/icons/icon.ico');
const VERSION = '2.3.1';
const [MAJ, MIN, PAT] = VERSION.split('.').map((n) => parseInt(n, 10));

const data = fs.readFileSync(DST);
const exe = ResEdit.NtExecutable.from(data, { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);

const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
const strings = {
  CompanyName: 'deepcode',
  FileDescription: 'deepcode',
  FileVersion: VERSION,
  InternalName: 'deepcode',
  LegalCopyright: 'MIT License',
  OriginalFilename: 'deepcode.exe',
  ProductName: 'deepcode',
  ProductVersion: VERSION,
  Comments: 'https://github.com/mmmidk/deepcode',
  Homepage: 'https://github.com/mmmidk/deepcode',
};
for (const vi of viList) {
  for (const lang of vi.getAllLanguagesForStringValues()) vi.setStringValues(lang, strings);
  vi.setFileVersion(MAJ, MIN, PAT, 0);
  vi.setProductVersion(MAJ, MIN, PAT, 0);
  vi.outputToResourceEntries(res.entries);
}

const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(ICO));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
for (const g of groups) {
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, iconFile.icons.map((i) => i.data));
}

res.outputResource(exe);
const out = Buffer.from(exe.generate());
fs.writeFileSync(TMP, out);
fs.renameSync(TMP, DST);
console.log('wrote', DST, out.length, 'bytes', 'version', VERSION, 'version blocks', viList.length, 'icon groups', groups.length);
