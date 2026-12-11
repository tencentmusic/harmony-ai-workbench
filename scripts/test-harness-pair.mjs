import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { loadWorkbenchEnv } from './render-opencode-config.mjs'
import { harnessRoot, handshakeHarness, executionTools, verifyHarness, harnessReviewFacts, harnessRuleTools } from '../src/server/modules/cloud-agent/harness.ts'
import { scopeReviewBlockers } from '../src/server/modules/cloud-agent/harness-domain.ts'

// Use real Workbench tools and Python processes, with isolated synthetic source only.
loadWorkbenchEnv()
const live = process.argv.includes('--live')
const signal = AbortSignal.timeout(live ? 360000 : 180000)
const capabilities = await handshakeHarness(signal)
const temporary = await mkdtemp(path.join(os.tmpdir(), 'workbench-harness-pair-'))
const fixtureScript = `import sys,json,tempfile
from pathlib import Path
sys.path.insert(0,sys.argv[1])
import test_migration_harness as f
original=tempfile.TemporaryDirectory
tempfile.TemporaryDirectory=lambda: original(dir=sys.argv[2])
c=f.MigrationHarnessTests(); c.setUp()
initial={name:c.read(name) for name in ('manifest','evidence','parity')}
c.mark_context(); c.mark_evidence()
c.approve_scope_fixture=lambda: None
c.mark_scope()
context=c.read('manifest')['code_intelligence']; evidence=c.read('evidence')
parity=c.read('parity'); parity['scope_approval']=initial['parity']['scope_approval']
for name,value in initial.items(): c.write(name,value)
m=c.read('manifest')
print(json.dumps({'root':str(c.root.resolve()),'run':str(c.run_dir.resolve()),'android':str(c.android.resolve()),'harmony':str(c.harmony.resolve()),'manifest':m,'context':context,'evidence':evidence,'parity':parity}))
c.temporary._finalizer.detach()`

try {
  const fixture = JSON.parse(execFileSync(process.env.CLOUD_AGENT_HARNESS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-c', fixtureScript, path.join(harnessRoot(), 'skills/android-to-harmony-feature-rollout/tests'), temporary],
    { encoding: 'utf8', windowsHide: true, timeout: 60000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } }))
  const workspace = { identity: 'synthetic-public-pair', continuous: true, materialVersion: 1,
    artifactRoot: fixture.manifest.artifact_root, runDir: fixture.run,
    androidRoot: fixture.android, harmonyRoot: fixture.harmony, branch: fixture.manifest.harmony.branch,
    baseSha: fixture.manifest.harmony.head, androidPrefixes: [''], harmonyPrefixes: [''],
    appId: 'demo-project', title: 'Synthetic source analysis', profile: path.join(fixture.root, 'profile.md') }
  const published = []
  const tools = await executionTools(workspace, signal, async status => { published.push(status.phase) }, false)
  const tool = name => {
    const found = tools.find(item => item.definition.name === name)
    assert.ok(found, `Missing real Workbench tool: ${name}`)
    return found
  }
  await tool('source_read').call({ platform: 'android', path: 'EntryFragment.java' })
  await tool('harness_start').call({ androidEntry: 'EntryFragment.java', harmonyTarget: 'entry.ets' })
  await tool('harness_record').call({ command: 'record-context', operationId: 'pair-context', payload: fixture.context })
  await tool('harness_record').call({ command: 'record-evidence', operationId: 'pair-evidence', payload: fixture.evidence })
  await tool('harness_record').call({ command: 'record-parity', operationId: 'pair-scope-draft', payload: fixture.parity })
  const analysis = await verifyHarness(workspace, signal, 'evidence_ready')
  assert.equal(analysis.status.phase, 'evidence_ready', JSON.stringify(analysis.raw.blockers))
  assert.equal(analysis.status.nodes.find(node => node.id === 'evidence_ready')?.status, 'passed')
  assert.deepEqual(scopeReviewBlockers(analysis.status.blockers), [])
  assert.ok(analysis.status.blockers.some(issue => issue.code === 'review_scope_pending'))
  const review = await harnessReviewFacts(workspace, signal)
  assert.match(review.digest, /^[a-f0-9]{64}$/)
  assert.ok(review.content.length > 0)
  assert.equal((await verifyHarness(workspace, signal, 'delivery_ready')).raw.verified, false)
  assert.equal(analysis.raw.gates.scope_approved, false)
  let modelAnalysis
  if (live) {
    const { runAnalysisInstance } = await import('../src/server/modules/cloud-agent/runtime.ts')
    const { startTaskTools } = await import('../src/server/modules/cloud-agent/task-tools.ts')
    const reads = new Set()
    const ruleReads = new Set()
    const reader = tool('source_read')
    const rules = harnessRuleTools().map(rule => ({ ...rule, call: async args => {
      const result = await rule.call(args)
      if (rule.definition.name === 'harness_rule') ruleReads.add(args.path)
      return result
    } }))
    const endpoint = await startTaskTools([{ ...reader, call: async args => {
      const result = await reader.call(args)
      reads.add(`${args.platform}:${args.path}`)
      return result
    } }, ...rules, tool('harness_status')], signal, async () => {})
    let receipt
    try {
      const answer = await runAnalysisInstance({ model: process.env.CLOUD_AGENT_TEST_MODEL || 'gpt-6-sol', signal,
        prompt: 'This is a sanitized analysis request using synthetic source. Analyze a proposed Harmony port of the Android entry. Read START_HERE.md through task_harness_rule, and call task_source_read to read android EntryFragment.java and harmony entry.ets. Explain what the actual source proves, the proposed approach, and what evidence is missing. Do not invent behavior, modify source, or claim approval/build/device success. Return only JSON with summary (string), requirements, approach, acceptance, and questions (arrays of strings). Use Simplified Chinese for values.',
        taskMcp: endpoint.config, onInstance: async value => { receipt = value }, onProgress: async () => {} })
      const parsed = JSON.parse(answer.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''))
      assert.equal(typeof parsed.summary, 'string')
      for (const key of ['requirements', 'approach', 'acceptance', 'questions']) assert.ok(Array.isArray(parsed[key]))
      assert.ok(reads.has('android:EntryFragment.java') && reads.has('harmony:entry.ets'), 'Model must read both actual source files')
      assert.ok(ruleReads.has('START_HERE.md'), 'Model must read the actual Harness entry rules')
      assert.ok(receipt?.stoppedAt, 'Model process must be stopped')
      modelAnalysis = { ...parsed, sourceReads: [...reads], ruleReads: [...ruleReads], stopped: true }
    } finally {
      await endpoint.close()
    }
  }
  const source = path.join(workspace.androidRoot, 'EntryFragment.java')
  await writeFile(source, `${await readFile(source, 'utf8')}\n// source changed after analysis\n`)
  const stale = await verifyHarness(workspace, signal, 'evidence_ready')
  assert.notEqual(stale.status.nodes.find(node => node.id === 'evidence_ready')?.status, 'passed', 'Stale evidence must not pass')
  console.log(JSON.stringify({ passed: true, implementation: capabilities.implementation_id,
    engineFiles: Object.keys(capabilities.quality_contract.engine_files).length,
    analysisPhase: analysis.status.phase, reviewDigest: review.digest, published,
    staleEvidenceRejected: true, humanApprovalGranted: false, deliveryGranted: false,
    modelAnalysis,
    scope: live ? 'Real model analysis of synthetic source; no build or device acceptance' : 'Synthetic Workbench/Python integration; no model, build or device acceptance' }, null, 2))
} finally {
  await rm(temporary, { recursive: true, force: true })
}
