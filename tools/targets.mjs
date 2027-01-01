import { join } from 'node:path'

export function target(platform = process.platform, arch = process.arch) {
  if (!['darwin', 'win32', 'linux'].includes(platform) || !['x64', 'arm64'].includes(arch))
    throw Error('不支持的桌面目标 ' + platform + '-' + arch)
  const mac = platform === 'darwin'
  const windows = platform === 'win32'
  return {
    platform,
    arch,
    mac,
    windows,
    folder: 'UESTC.do-' + platform + '-' + arch,
    executable: mac
      ? join('UESTC.do.app', 'Contents', 'MacOS', 'UESTC.do')
      : windows
        ? 'UESTC.do.exe'
        : 'UESTC.do',
  }
}
