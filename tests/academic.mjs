import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSchool } from '../tools/school.mjs'
import { School } from '../src/school.mjs'
import { runAcademicCase } from './academic-case.mjs'
const dir = mkdtempSync(join(tmpdir(), 'campus-fixture-'))
const program = join(dir, 'SchoolTest')
buildSchool(program, true)
const school = new School(program, true)
try {
  await runAcademicCase(school, (data) => school.send('fixture', data))
  console.log('WebKit EAMS fixture OK')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
