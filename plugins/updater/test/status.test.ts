import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readRun, tail, versionOf } from '../src/status.ts'

test('no record is no run', () => {
  assert.equal(readRun(null, null, null).state, 'none')
  assert.equal(readRun('not json', null, null).state, 'none')
})

test('a running record whose unit has gone is interrupted', () => {
  const record = '{"state":"running","unit":"dsh-crew-update-1","startedAt":"2026-12-02T00:00:00Z","endedAt":null,"exitCode":null}'
  assert.equal(readRun(record, 'a\nb\n', true).state, 'running')
  assert.equal(readRun(record, 'a\nb\n', false).state, 'interrupted')
  assert.equal(readRun(record, 'a\nb\n', true).log, 'a\nb')
})

test('finished runs keep their exit code', () => {
  const run = readRun('{"state":"failed","unit":"u","startedAt":"s","endedAt":"e","exitCode":3}', '', false)
  assert.deepEqual([run.state, run.exitCode, run.endedAt], ['failed', 3, 'e'])
})

test('tail and version', () => {
  assert.equal(tail('1\n2\n3\n4\n', 2), '3\n4')
  assert.equal(versionOf('{"version":"0.2.3-alpha.3"}'), '0.2.3-alpha.3')
  assert.equal(versionOf('{}'), null)
  assert.equal(versionOf(null), null)
})
