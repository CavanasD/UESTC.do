import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { queries, scanScript } from '../src/academic.mjs'
// Compile the fixed menu readers into WebKit's host. IPC accepts only operation names.
export function buildSchool(output, fixture = false) {
  const dir = mkdtempSync(join(tmpdir(), 'school-reader-'))
  try {
    const source = join(dir, 'School.swift')
    const table = Object.entries(queries)
      .map(
        ([key, labels]) =>
          JSON.stringify(key) + ':"' + Buffer.from(scanScript(labels)).toString('base64') + '"',
      )
      .join(',\n')
    const code = readFileSync('src/School.swift', 'utf8').replace('/*READERS*/', () => table)
    writeFileSync(source, code)
    execFileSync('swiftc', [...(fixture ? ['-D', 'SCHOOL_TEST'] : ['-O']), source, '-o', output], {
      stdio: 'inherit',
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
