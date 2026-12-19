/**
 * Runs a user-supplied regex in a short-lived child Node process with a hard
 * timeout, so a catastrophic-backtracking pattern can be killed instead of
 * freezing the agent. No dynamic code is evaluated in this process.
 */
import { spawnSync } from 'node:child_process'

const CHILD = `
const [pattern, flags, samplesRaw, optsRaw] = process.argv.slice(1);
let result;
try {
  const samples = JSON.parse(samplesRaw);
  const opts = JSON.parse(optsRaw);
  const replaceWith = opts.replace;
  const out = [];
  for (const sample of samples) {
    const re = new RegExp(pattern, flags);
    const m = re.exec(sample);
    let replaced;
    if (replaceWith !== null) replaced = sample.replace(new RegExp(pattern, flags), replaceWith);
    out.push({
      sample,
      match: Boolean(m),
      matchText: m ? m[0] : null,
      index: m ? m.index : -1,
      groups: m ? Array.from(m).slice(1) : [],
      replaced
    });
  }
  result = { ok: true, results: out };
} catch (e) {
  result = { ok: false, error: e && e.message ? e.message : String(e) };
}
process.stdout.write(JSON.stringify(result));
`

export const TEST_TIMEOUT_MS = 400

export function safeRegexTest(pattern, flags, samples, replace, timeoutMs = TEST_TIMEOUT_MS) {
  pattern = String(pattern ?? '')
  flags = String(flags ?? '')
  const list = (Array.isArray(samples) ? samples : [String(samples ?? '')]).map(String)
  const useReplace = typeof replace === 'string'
  const child = spawnSync(process.execPath, ['-e', CHILD, pattern, flags, JSON.stringify(list), JSON.stringify({ replace: useReplace ? replace : null })], {
    encoding: 'utf8',
    timeout: Math.min(1000, Math.max(50, Number(timeoutMs) || TEST_TIMEOUT_MS)),
    killSignal: 'SIGKILL',
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  })
  if (child.error && child.error.code === 'ETIMEDOUT') {
    return { ok: false, timedOut: true, error: `Pattern took longer than ${timeoutMs}ms on the sample input — likely catastrophic backtracking (ReDoS). Aborted.`, results: [] }
  }
  if (child.status !== 0 && child.signal) {
    return { ok: false, timedOut: true, error: 'Pattern was aborted after the time limit (possible ReDoS).', results: [] }
  }
  let parsed
  try {
    parsed = JSON.parse(child.stdout || '{}')
  } catch {
    return { ok: false, timedOut: false, error: `Regex worker failed: ${(child.stderr || child.stdout || 'no output').slice(0, 300)}`, results: [] }
  }
  if (!parsed.ok) return { ok: false, timedOut: false, error: parsed.error || 'invalid regex', results: [] }
  return { ok: true, timedOut: false, results: parsed.results }
}

export function formatTestResult(pattern, flags, outcome) {
  if (!outcome.ok) return `## /${pattern}/${flags}\n\n❌ ${outcome.error}`
  const lines = [`## /${pattern}/${flags} — ${outcome.results.length} sample(s)`]
  for (const r of outcome.results) {
    lines.push('')
    lines.push(`${r.match ? '✅' : '❌'} \`${r.sample}\``)
    if (r.match) {
      lines.push(`   matched: \`${r.matchText}\` at index ${r.index}`)
      if (r.groups.length) lines.push(`   groups: ${r.groups.map((g, i) => `$${i + 1}=${g === undefined ? '∅' : `\`${g}\``}`).join(', ')}`)
    } else {
      lines.push('   no match')
    }
    if (r.replaced !== undefined) lines.push(`   replaced: \`${r.replaced}\``)
  }
  return lines.join('\n')
}