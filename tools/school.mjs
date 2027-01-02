import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { queries, scanScript } from '../src/academic.mjs'
import { hiddenWeChatCode, identityCode, statusCode } from '../src/school-status.mjs'
import { listScript } from '../src/notices/reader.mjs'
import { computingLists } from '../src/notices/catalog.mjs'
import { transcriptCode, semesterGradesCode, gradeDetailCode } from '../src/transcript.mjs'
import { catalogCode } from '../src/course/scripts.mjs'
import { installFill } from '../src/vault/form.mjs'
import { loginSite } from '../src/vault/sites.mjs'
import { schoolSignIn } from '../src/vault/idas.mjs'
import { campusScript, nextCode } from '../src/learning/campus-reader.mjs'
// Compile the fixed menu readers into WebKit's host. IPC accepts only operation names.
export function buildSchool(output, fixture = false) {
  const dir = mkdtempSync(join(tmpdir(), 'school-reader-'))
  try {
    const source = join(dir, 'main.swift')
    const table = Object.entries(queries)
      .map(
        ([key, labels]) =>
          JSON.stringify(key) + ':"' + Buffer.from(scanScript(labels)).toString('base64') + '"',
      )
      .join(',\n')
    const fill = `if (location.origin==='https://idas.uestc.edu.cn' && location.pathname==='/authserver/login') {
      const identify = ${loginSite.toString()}
      const site = identify(location.href)
      ;(${installFill.toString()})(site, identify,
        (action) => window.webkit.messageHandlers.fillLogin.postMessage({site, action: action || 'manual'}),
        ${schoolSignIn.toString()})
    }`
    const code = readFileSync('src/School.swift', 'utf8')
      .replace('/*READERS*/', () => table)
      .replace('/*FILL*/', () => Buffer.from(fill).toString('base64'))
      .replace('/*CAMPUS_LIST*/', () => Buffer.from(campusScript).toString('base64'))
      .replace('/*CAMPUS_NEXT*/', () => Buffer.from(nextCode).toString('base64'))
      .replace('/*STATUS*/', () => Buffer.from(statusCode).toString('base64'))
      .replace('/*IDENTITY*/', () => Buffer.from(identityCode).toString('base64'))
      .replace('/*WECHAT*/', () => Buffer.from(hiddenWeChatCode).toString('base64'))
      .replace('/*TRANSCRIPT*/', () => Buffer.from(transcriptCode).toString('base64'))
      .replace('/*SEMESTER_GRADES*/', () => Buffer.from(semesterGradesCode).toString('base64'))
      .replace('/*GRADE_DETAIL*/', () => Buffer.from(gradeDetailCode).toString('base64'))
      .replace('/*CATALOG*/', () => Buffer.from(catalogCode).toString('base64'))
      .replace('/*LISTS*/', () => computingLists.map((url) => JSON.stringify(url)).join(','))
      .replace('/*LINKS*/', () => Buffer.from(listScript).toString('base64'))
    writeFileSync(source, code)
    execFileSync(
      'swiftc',
      [
        ...(fixture ? ['-D', 'SCHOOL_TEST'] : ['-O']),
        source,
        'src/notices/College.swift',
        'src/learning/CampusWebKit.swift',
        '-o',
        output,
      ],
      {
        stdio: 'inherit',
      },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
