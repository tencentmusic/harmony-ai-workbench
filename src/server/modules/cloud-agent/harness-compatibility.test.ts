import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { harnessCommand } from './harness'
import { CloudError } from './domain'

test('missing legacy entry reports the complete compatibility package before spawning Python', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'harness-incompatible-'))
  const previousRoot = process.env.CLOUD_AGENT_HARNESS_ROOT
  const previousPython = process.env.CLOUD_AGENT_HARNESS_PYTHON
  try {
    await mkdir(path.join(root, 'scripts'))
    await writeFile(path.join(root, 'scripts/harness.py'), 'raise RuntimeError("must not run")\n')
    process.env.CLOUD_AGENT_HARNESS_ROOT = root
    process.env.CLOUD_AGENT_HARNESS_PYTHON = path.join(root, 'not-a-python')
    await assert.rejects(harnessCommand(['capabilities'], AbortSignal.timeout(10000)), error =>
      error instanceof CloudError && error.status === 503 &&
      error.message.includes('compat/workbench-1.11/android-harmony-migration-harness') &&
      error.message.includes('CLOUD_AGENT_HARNESS_ROOT'))
  } finally {
    if (previousRoot === undefined) delete process.env.CLOUD_AGENT_HARNESS_ROOT
    else process.env.CLOUD_AGENT_HARNESS_ROOT = previousRoot
    if (previousPython === undefined) delete process.env.CLOUD_AGENT_HARNESS_PYTHON
    else process.env.CLOUD_AGENT_HARNESS_PYTHON = previousPython
    await rm(root, { recursive: true, force: true })
  }
})
