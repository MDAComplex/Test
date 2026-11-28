// Icon und Programm-Infos in die EXE schreiben (reines JavaScript, kein wine nötig)
import * as ResEdit from 'resedit';
import * as PE from 'pe-library';
import fs from 'fs';
import path from 'path';
export default async function (ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const exePath = path.join(ctx.appOutDir, 'Zone Rush.exe');
  const exe = PE.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = PE.NtExecutableResource.from(exe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(process.cwd(), 'build', 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const ids = groups.length ? groups.map((g) => g.id) : [1];
  for (const id of ids) ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, groups.find((g) => g.id === id)?.lang ?? 1033, ico.icons.map((i) => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  if (vi) {
    vi.setStringValues({ lang: 1033, codepage: 1200 }, { FileDescription: 'Zone Rush', ProductName: 'Zone Rush', CompanyName: 'Zone Rush', InternalName: 'Zone Rush', OriginalFilename: 'Zone Rush.exe' });
    vi.setFileVersion(1, 0, 0, 0, 1033); vi.setProductVersion(1, 0, 0, 0, 1033);
    vi.outputToResourceEntries(res.entries);
  }
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log('  • Icon in EXE gesetzt');
}
