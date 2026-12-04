/**
 * B2: npm audit (production dependencies) has no critical/high/moderate
 * findings, and the low ones all come from the accepted KaTeX advisory.
 * Reads public advisory data from npm (needs network).
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { describe, expect, test } from 'vitest'

const execFileAsync = promisify(execFile)
const ACCEPTED_LOW_ADVISORIES = new Set(['GHSA-238p-pmpm-9mq7'])

interface AuditVia {
  url?: string
  severity?: string
}

interface AuditReport {
  metadata: { vulnerabilities: Record<string, number> }
  vulnerabilities: Record<string, { severity: string; via: Array<string | AuditVia> }>
}

async function audit(): Promise<AuditReport> {
  try {
    const { stdout } = await execFileAsync('npm', ['audit', '--omit=dev', '--json'], {
      maxBuffer: 32 * 1024 * 1024
    })
    return JSON.parse(stdout) as AuditReport
  } catch (error) {
    // npm audit exits with 1 when it finds anything; the JSON is still on stdout.
    const stdout = (error as { stdout?: string }).stdout
    if (!stdout) throw error
    return JSON.parse(stdout) as AuditReport
  }
}

describe('B2 dependency audit', () => {
  test('critical, high and moderate are 0; low only from accepted advisories', async () => {
    const report = await audit()
    const counts = report.metadata.vulnerabilities
    expect(counts.critical).toBe(0)
    expect(counts.high).toBe(0)
    expect(counts.moderate).toBe(0)

    // Every low finding must trace back to an accepted advisory.
    const advisories = new Set<string>()
    for (const entry of Object.values(report.vulnerabilities)) {
      expect(entry.severity).toBe('low')
      for (const via of entry.via) {
        if (typeof via === 'object' && via.url) {
          advisories.add(via.url.split('/').pop() ?? via.url)
        }
      }
    }
    for (const id of advisories) {
      expect(ACCEPTED_LOW_ADVISORIES.has(id)).toBe(true)
    }
  })
})
