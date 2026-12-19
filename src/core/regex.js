import { tokenize } from './tokens.js'

const VALID_FLAGS = /^[dgimsuvy]*$/

export function assertValidFlags(flags) {
  const f = String(flags ?? '')
  if (!VALID_FLAGS.test(f)) throw new Error(`Invalid regex flags "${f}". Allowed: d g i m s u v y`)
  if (new Set(f).size !== f.length) throw new Error(`Duplicate regex flags in "${f}".`)
  return f
}

export function compile(pattern, flags = '') {
  assertValidFlags(flags)
  try {
    return new RegExp(pattern, flags)
  } catch (error) {
    throw new Error(`Invalid regular expression: ${error.message}`)
  }
}

export function captureGroups(pattern) {
  const tokens = tokenize(pattern)
  const groups = []
  let depth = 0
  for (const t of tokens) {
    if (t.type === 'group' && t.start) {
      if (t.kind === 'capture' || t.kind === 'named-capture') {
        groups.push({ index: groups.length + 1, name: t.name ?? null, kind: t.kind })
      }
      depth += 1
    } else if (t.type === 'group' && !t.start) {
      depth -= 1
    }
  }
  return groups
}

export function detectRedos(pattern) {
  const tokens = tokenize(pattern)
  const stack = [{ hasQuant: false, hasAlt: false }]
  const findings = []
  let repeatRun = 0
  for (const t of tokens) {
    if (t.type === 'group' && t.start) {
      stack.push({ hasQuant: false, hasAlt: false })
      continue
    }
    const frame = stack[stack.length - 1]
    if (t.type === 'group' && !t.start) {
      const popped = stack.pop() ?? { hasQuant: false, hasAlt: false }
      const outer = t.quant && (t.quant.max === Infinity || t.quant.min >= 2)
      if (popped.hasQuant && outer) {
        findings.push({ level: 'HIGH', token: t.raw, reason: 'nested quantifier: a repeated group that itself contains repetition can backtrack exponentially' })
      } else if (popped.hasAlt && outer) {
        findings.push({ level: 'MEDIUM', token: t.raw, reason: 'a repeated group containing alternation can backtrack badly on near-misses' })
      }
      if (t.quant && outer) frame.hasQuant = true
      continue
    }
    if (t.quant && (t.quant.max === Infinity || t.quant.min >= 2)) {
      frame.hasQuant = true
      if ((t.raw.startsWith('.*') || t.raw.startsWith('.+')) && !t.quant.lazy) {
        repeatRun += 1
        if (repeatRun >= 2) findings.push({ level: 'MEDIUM', token: t.raw, reason: 'consecutive greedy ".*" / ".+" wildcards overlap and cause heavy backtracking' })
      } else {
        repeatRun = 0
      }
    } else {
      repeatRun = 0
    }
    if (t.type === 'alternation') frame.hasAlt = true
  }
  const level = findings.some((f) => f.level === 'HIGH') ? 'HIGH' : findings.some((f) => f.level === 'MEDIUM') ? 'MEDIUM' : 'NONE'
  return { level, findings }
}

export function findPitfalls(pattern, flags, tokens) {
  const out = []
  if (tokens.some((t) => t.type === 'dot') && !flags.includes('s')) {
    out.push('The unescaped "." matches ANY character (not a literal dot). Write \\. for a dot; add the s flag if you want it to match newlines.')
  }
  if (!flags.includes('m') && (tokens.some((t) => t.type === 'anchor' && t.raw === '^') || tokens.some((t) => t.type === 'anchor' && (t.raw === '$' || t.raw === '^'))) && pattern.includes('\n')) {
    out.push('Line anchors ^ and $ need the m flag to work per line.')
  }
  const hasStart = tokens[0]?.type === 'anchor' && tokens[0].raw === '^'
  const hasEnd = tokens[tokens.length - 1]?.type === 'anchor' && tokens[tokens.length - 1].raw === '$'
  if (!hasStart || !hasEnd) {
    out.push(`The pattern is not anchored${hasStart ? '' : ' at the start (^)'}${hasEnd ? '' : ' or the end ($)'} — it will match a substring inside a longer string.`)
  }
  if (tokens.some((t) => t.type === 'alternation') && !pattern.includes('(?:') && !pattern.includes('(')) {
    out.push('Alternation | has the lowest precedence: "^a|b$" means "(^a)|(b$)". Wrap the alternatives in (?:...).')
  }
  if (tokens.some((t) => t.quant && t.quant.max === Infinity && !t.quant.lazy && (t.raw.startsWith('.*') || t.raw.startsWith('.+')))) {
    out.push('A greedy .* or .+ swallows the rest of the line. Prefer a negated character class like [^"]* or a lazy quantifier .*?.')
  }
  if (flags.includes('g') && tokens.length > 0) {
    out.push('With the g flag, RegExp.test()/exec() keep a lastIndex cursor between calls — create a new regex per check or reset lastIndex.')
  }
  if (tokens.some((t) => t.type === 'class' && /[a-z]/i.test(t.raw)) && !flags.includes('i')) {
    out.push('Character classes like [a-z] are case-sensitive unless the i flag is set.')
  }
  if (tokens.some((t) => t.type === 'escape' && t.raw === '\\d') && flags.includes('u')) {
    out.push('In Unicode (u) mode \\d also matches only ASCII digits 0-9; use \\p{Nd} with the u flag for all Unicode digits.')
  }
  return out
}

export function explainRegex(pattern, flags = '') {
  pattern = String(pattern ?? '')
  flags = assertValidFlags(flags)
  compile(pattern, flags)
  const tokens = tokenize(pattern)
  const groups = captureGroups(pattern)
  const redos = detectRedos(pattern)
  const pitfalls = findPitfalls(pattern, flags, tokens)

  const rows = tokens.map((t, i) => ({ n: i + 1, token: t.raw, meaning: t.text }))
  const plain = []
  for (const t of tokens) {
    if (t.type === 'group' && !t.start) continue
    if (t.type === 'group' && t.start) plain.push(t.text.replace(/^start of /, 'open '))
    else plain.push(t.quant ? `${t.text}, ${quantPhrase(t.quant)}` : t.text)
  }

  const lines = []
  lines.push(`## /${pattern}/${flags}`)
  lines.push('')
  lines.push('### How to read it')
  for (const r of rows) lines.push(`${r.n}. \`${r.token}\` — ${r.meaning}`)
  lines.push('')
  lines.push('### In plain words')
  lines.push(`Matches: ${plain.join(' → ')}.`)
  lines.push('')
  lines.push('### Capture groups')
  if (groups.length === 0) lines.push('None. Wrapping part of the pattern in (...) creates a group you can extract or back-reference.')
  else for (const g of groups) lines.push(`${g.index}. ${g.name ? `named "${g.name}"` : 'positional'} — use match[${g.index}]${g.name ? ` or match.groups.${g.name}` : ''}`)
  lines.push('')
  lines.push(`### ReDoS risk: ${redos.level}`)
  if (redos.level === 'NONE') lines.push('No nested-quantifier or consecutive wildcard pattern detected by the static scan. Always test on hostile input if the pattern runs on user data.')
  else for (const f of redos.findings) lines.push(`- [${f.level}] \`${f.token}\`: ${f.reason}`)
  lines.push('')
  lines.push('### Pitfalls & notes')
  if (pitfalls.length === 0) lines.push('No common pitfalls detected.')
  else for (const p of pitfalls) lines.push(`- ${p}`)
  lines.push('')
  lines.push('If Regex Explain saved you a debugging session, ⭐ github.com/liuhange789/dsh-regex-explain')
  return { pattern, flags, tokens: rows, groups, redos, pitfalls, markdown: lines.join('\n') }
}

function quantPhrase(q) {
  if (q.min === q.max) return `exactly ${q.min} times`
  if (q.max === Infinity) return q.min === 0 ? `${q.lazy ? 'as few as possible' : 'greedily'}, 0+ times` : `${q.lazy ? 'as few as possible' : 'greedily'}, 1+ times`
  return `${q.lazy ? 'lazily' : 'greedily'} ${q.min}–${q.max} times`
}

const ESCAPE_RE = /[.*+?^${}()|[\]\\]/g
export const escapeLiteral = (s) => String(s).replace(ESCAPE_RE, '\\$&')

function commonPrefix(list) {
  let p = list[0]
  for (const s of list) while (!s.startsWith(p)) p = p.slice(0, -1)
  return p
}
function commonSuffix(list, maxLen) {
  let s = list[0].slice(list[0].length - maxLen)
  for (const item of list) {
    const tail = item.slice(item.length - maxLen)
    while (!tail.endsWith(s)) s = s.slice(1)
  }
  return s
}

export function buildRegex(description, examplesYes = [], examplesNo = []) {
  const yes = (Array.isArray(examplesYes) ? examplesYes : []).map(String).filter((s) => s.length > 0)
  const no = (Array.isArray(examplesNo) ? examplesNo : []).map(String).filter((s) => s.length > 0)
  const desc = String(description ?? '')
  if (yes.length === 0) throw new Error('regex_build needs at least one positive example in examples_yes.')

  const minLen = Math.min(...yes.map((s) => s.length))
  let prefix = commonPrefix(yes).slice(0, Math.max(0, minLen - 1))
  let suffix = commonSuffix(yes, Math.max(0, minLen - prefix.length - 1))
  if (minLen <= 1) { prefix = ''; suffix = '' }
  const middles = [...new Set(yes.map((s) => s.slice(prefix.length, s.length - suffix.length)))]

  let core
  if (middles.every((m) => /^\d+$/.test(m))) core = '\\d+'
  else if (middles.every((m) => /^[A-Za-z]+$/.test(m))) core = '[A-Za-z]+'
  else if (middles.length === 1) core = escapeLiteral(middles[0])
  else core = `(?:${middles.sort((a, b) => b.length - a.length).map(escapeLiteral).join('|')})`

  let flags = ''
  if (/case[- ]?insensitive|ignore case|忽略大小写|不区分大小写/i.test(desc)) flags += 'i'
  if (/multiline|per line|多行/i.test(desc)) flags += 'm'
  if (/dotall|dot matches newline|单行/i.test(desc)) flags += 's'

  const anchored = new RegExp(`^${escapeLiteral(prefix)}${core}${escapeLiteral(suffix)}$`, flags)
  const checks = [
    ...yes.map((s) => ({ sample: s, expected: true, matched: anchored.test(s) })),
    ...no.map((s) => ({ sample: s, expected: false, matched: anchored.test(s) })),
  ]
  const failed = checks.filter((c) => c.expected !== c.matched)
  const pattern = `^${escapeLiteral(prefix)}${core}${escapeLiteral(suffix)}$`

  const lines = []
  lines.push(`## Suggested pattern: \`/${pattern}/${flags}\``)
  lines.push('')
  lines.push(`Built from ${yes.length} positive and ${no.length} negative example(s).`)
  lines.push('')
  lines.push('| Example | Should match | Actually matches | OK |')
  lines.push('| --- | --- | --- | --- |')
  for (const c of checks) lines.push(`| \`${c.sample}\` | ${c.expected ? 'yes' : 'no'} | ${c.matched ? 'yes' : 'no'} | ${c.expected === c.matched ? '✓' : '✗'} |`)
  lines.push('')
  if (failed.length) {
    lines.push(`⚠️ ${failed.length} example(s) did not match the expectation. The pattern is a starting point — tighten it with the explanation below.`)
    lines.push('')
  } else {
    lines.push('All examples behave as expected.')
    lines.push('')
  }
  lines.push(explainRegex(pattern, flags).markdown)
  return { pattern, flags, checks, failed: failed.length, markdown: lines.join('\n') }
}