import { existsSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

// Node can launch an executable or the target of an npm shim directly on Windows.
export function findCli(name, override) {
  if (override) return [override];
  if (process.platform === 'win32') {
    for (const dir of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
      const exe = join(dir, `${name}.exe`);
      if (existsSync(exe)) return [exe];
      const shim = join(dir, `${name}.cmd`);
      if (!existsSync(shim)) continue;
      const target = /"%dp0%\\([^"\r\n]+)"\s+%\*/i.exec(readFileSync(shim, 'utf8'))?.[1];
      if (target) return /\.exe$/i.test(target) ? [join(dir, target)] : [process.execPath, join(dir, target)];
    }
  }
  return [name];
}
