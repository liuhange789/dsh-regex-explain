import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, name, inject } from '../src/index.js'
import { buildRegex, detectRedos, explainRegex } from '../src/core/regex.js'
import { safeRegexTest } from '../src/core/safeTest.js'

function mockCtx() {
  const tools = new Map()
  const commands = new Map()
  return {
    tools,
    commands,
    ctx: {
      log() {},
      tools: { register: (d) => { tools.set(d.name, d); return () => tools.delete(d.name) } },
      commands: { register: (d) => { commands.set(d.name, d); return () => commands.delete(d.name) } },
    },
  }
}

test('plugin contract: 3 tools + 1 command, disposers release them', () => {
  const { ctx, tools, commands } = mockCtx()
  const dispose = apply(ctx)
  assert.equal(name, 'dsh-regex-explain')
  assert.deepEqual([...inject].sort(), ['commands', 'tools'])
  assert.deepEqual([...tools.keys()].sort(), ['regex_build', 'regex_explain', 'regex_test'])
  assert.deepEqual([...commands.keys()], ['regex'])
  dispose()
  assert.equal(tools.size, 0)
  assert.equal(commands.size, 0)
})

test('regex_explain: lists named group, tokens, no ReDoS, anchored', () => {
  const r = explainRegex('^(?<user>[a-z]+)@(\\w+)\\.com$', 'i')
  assert.equal(r.redos.level, 'NONE')
  assert.ok(r.groups.some((g) => g.name === 'user'))
  assert.ok(r.groups.some((g) => g.index === 2))
  assert.match(r.markdown, /\(\?<user>/)
  assert.match(r.markdown, /\\w\+/)
  assert.ok(!r.pitfalls.some((p) => /case-sensitive/.test(p)), 'i flag is set so classes are not flagged')
  assert.ok(!r.pitfalls.some((p) => /not anchored/.test(p)))
  assert.ok(explainRegex('[a-z]+').pitfalls.some((p) => /case-sensitive/.test(p)))
})

test('regex_explain: flags a greedy .* and missing anchors as pitfalls', () => {
  const r = explainRegex('a.*b')
  assert.ok(r.pitfalls.some((p) => /not anchored/.test(p)))
  assert.ok(r.pitfalls.some((p) => /greedy/.test(p)))
})

test('ReDoS: (a+)+ is HIGH and times out in the child process instead of hanging', () => {
  assert.equal(detectRedos('(a+)+$').level, 'HIGH')
  assert.equal(detectRedos('(a|aa)+$').level, 'MEDIUM')
  const start = Date.now()
  const outcome = safeRegexTest('(a+)+$', '', ['a'.repeat(30) + '!'], undefined, 120)
  const elapsed = Date.now() - start
  assert.equal(outcome.ok, false)
  assert.equal(outcome.timedOut, true)
  assert.ok(elapsed < 4000, `worker should be killed quickly, took ${elapsed}ms`)
})

test('regex_test: matches, captures groups and replacement', () => {
  const outcome = safeRegexTest('(\\d{4})-(\\d{2})', 'g', ['2026-12 and 2027-01'], '$2/$1')
  assert.equal(outcome.ok, true)
  assert.equal(outcome.results[0].match, true)
  assert.equal(outcome.results[0].matchText, '2026-12')
  assert.deepEqual(outcome.results[0].groups, ['2026', '12'])
  assert.equal(outcome.results[0].replaced, '12/2026 and 01/2027')
})

test('regex_build: derives a digit core, verifies all examples', () => {
  const r = buildRegex('Order ids like ORD-123', ['ORD-12', 'ORD-345'], ['ORD-', 'PO-12', 'ORD-12a'])
  assert.equal(r.pattern, '^ORD-\\d+$')
  assert.equal(r.failed, 0)
  assert.equal(r.checks.length, 5)
})

test('/regex command explains a literal', async () => {
  const { ctx, commands } = mockCtx()
  apply(ctx)
  const res = await commands.get('regex').handler({ rawInput: '/^(foo|bar)+$/' })
  assert.equal(res.kind, 'success')
  assert.match(res.text, /OR/)
  const bad = await commands.get('regex').handler({ rawInput: '' })
  assert.equal(bad.kind, 'error')
})