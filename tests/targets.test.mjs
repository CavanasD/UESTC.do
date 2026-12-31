import assert from 'node:assert/strict'
import test from 'node:test'
import { join } from 'node:path'
import { target } from '../tools/targets.mjs'
test('桌面分发目录与运行文件按构建主机区分', () => {
  for (const arch of ['arm64', 'x64']) {
    assert.equal(target('win32', arch).folder, 'UESTC.do-win32-' + arch)
    assert.equal(target('win32', arch).executable, 'UESTC.do.exe')
    assert.equal(
      target('darwin', arch).executable,
      join('UESTC.do.app', 'Contents', 'MacOS', 'UESTC.do'),
    )
    assert.equal(target('linux', arch).executable, 'UESTC.do')
    assert.equal(target('linux', arch).mac, false)
  }
  assert.throws(() => target('android', 'arm64'))
  assert.throws(() => target('win32', 'ia32'))
})
