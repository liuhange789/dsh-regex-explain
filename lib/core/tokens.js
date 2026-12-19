/**
 * A small, dependency-free regex token scanner.
 * It is deliberately conservative: anything it cannot classify is reported as a literal.
 */

const CLASS_ESCAPES = {
  d: 'a digit 0-9',
  D: 'any character that is NOT a digit',
  w: 'a word character: letters, digits or underscore',
  W: 'any character that is NOT a word character',
  s: 'whitespace: space, tab, newline',
  S: 'any character that is NOT whitespace',
  b: 'a word boundary (zero-width)',
  B: 'a non-word boundary (zero-width)',
  n: 'a newline character',
  r: 'a carriage return',
  t: 'a tab character',
}

function readQuantifier(pattern, i) {
  const c = pattern[i]
  if (c === '*' || c === '+' || c === '?') {
    let raw = c
    let min = c === '+' ? 1 : 0
    let max = c === '?' ? 1 : Infinity
    let lazy = false
    if (pattern[i + 1] === '?') {
      lazy = true
      raw += '?'
      i += 1
    }
    return { raw, min, max, lazy, next: i + 1 }
  }
  if (c === '{') {
    const m = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i))
    if (!m) return null
    const min = Number(m[1])
    const max = m[2] === undefined ? min : m[3] === '' ? Infinity : Number(m[3])
    let raw = m[0]
    let lazy = false
    let next = i + raw.length
    if (pattern[next] === '?') {
      lazy = true
      raw += '?'
      next += 1
    }
    return { raw, min, max, lazy, next }
  }
  return null
}

function describeQuant(q) {
  const base = q.lazy ? 'lazily (as few as possible)' : 'greedily (as many as possible)'
  if (q.raw.startsWith('{')) {
    if (q.min === q.max) return `exactly ${q.min} times`
    if (q.max === Infinity) return `at least ${q.min} times, ${base}`
    return `between ${q.min} and ${q.max} times, ${base}`
  }
  if (q.raw[0] === '*') return `0 or more times, ${base}`
  if (q.raw[0] === '+') return `1 or more times, ${base}`
  return `0 or 1 time, ${base}`
}

export function tokenize(pattern) {
  const tokens = []
  let i = 0
  const push = (tok) => {
    const last = tokens[tokens.length - 1]
    if (tok.type === 'quantifier' && last && ['literal', 'class', 'escape', 'dot', 'group'].includes(last.type) && !last.quant) {
      last.quant = { raw: tok.raw, min: tok.min, max: tok.max, lazy: tok.lazy }
      last.raw += tok.raw
      return
    }
    tokens.push(tok)
  }
  while (i < pattern.length) {
    const c = pattern[i]
    if (c === '\\') {
      const next = pattern[i + 1]
      if (next === undefined) {
        push({ type: 'literal', raw: '\\', text: 'a trailing backslash (incomplete escape)' })
        i += 1
        continue
      }
      if (next === 'p' || next === 'P') {
        const m = /^\\[pP]\{[^}]*\}/.exec(pattern.slice(i))
        if (m) {
          push({ type: 'escape', raw: m[0], text: `a Unicode property escape ${m[0]}` })
          i += m[0].length
          continue
        }
      }
      if (/[1-9]/.test(next)) {
        push({ type: 'backref', raw: `\\${next}`, text: `the text matched by capture group ${next} again` })
      } else if (CLASS_ESCAPES[next]) {
        push({ type: 'escape', raw: `\\${next}`, text: CLASS_ESCAPES[next] })
      } else {
        push({ type: 'escape', raw: `\\${next}`, text: `the literal character "${next}"` })
      }
      i += 2
      continue
    }
    if (c === '[') {
      let j = i + 1
      if (pattern[j] === '^') j += 1
      if (pattern[j] === ']') j += 1
      while (j < pattern.length && pattern[j] !== ']') {
        if (pattern[j] === '\\') j += 2
        else j += 1
      }
      const raw = pattern.slice(i, Math.min(j + 1, pattern.length))
      const negated = raw[1] === '^'
      const body = negated ? raw.slice(2, -1) : raw.slice(1, -1)
      push({ type: 'class', raw, text: `${negated ? 'any single character NOT in' : 'any single character in'} the set [${body}]` })
      i = j + 1
      continue
    }
    if (c === '(') {
      const rest = pattern.slice(i)
      let kind = 'capture'
      let raw = '('
      let name
      let offset = 1
      if (rest.startsWith('(?:')) { kind = 'non-capture'; raw = '(?:'; offset = 3 }
      else if (rest.startsWith('(?<=')) { kind = 'lookbehind'; raw = '(?<='; offset = 4 }
      else if (rest.startsWith('(?<!')) { kind = 'neg-lookbehind'; raw = '(?<!'; offset = 4 }
      else if (rest.startsWith('(?=')) { kind = 'lookahead'; raw = '(?='; offset = 3 }
      else if (rest.startsWith('(?!')) { kind = 'neg-lookahead'; raw = '(?!'; offset = 3 }
      else if (rest.startsWith('(?<')) {
        const m = /^\(\?<([A-Za-z_$][\w$]*)>/.exec(rest)
        if (m) { kind = 'named-capture'; name = m[1]; raw = m[0]; offset = m[0].length }
      }
      push({ type: 'group', raw, kind, name, start: true, text: describeGroupStart(kind, name) })
      i += offset
      continue
    }
    if (c === ')') {
      push({ type: 'group', raw: ')', start: false, kind: 'end', text: 'end of the group' })
      i += 1
      continue
    }
    if (c === '|') {
      push({ type: 'alternation', raw: '|', text: 'OR — match whichever alternative works' })
      i += 1
      continue
    }
    const q = readQuantifier(pattern, i)
    if (q) {
      push({ type: 'quantifier', raw: q.raw, min: q.min, max: q.max, lazy: q.lazy, text: describeQuant(q) })
      i = q.next
      continue
    }
    if (c === '^') { push({ type: 'anchor', raw: '^', text: 'start of the string (or line with the m flag)' }); i += 1; continue }
    if (c === '$') { push({ type: 'anchor', raw: '$', text: 'end of the string (or line with the m flag)' }); i += 1; continue }
    if (c === '.') { push({ type: 'dot', raw: '.', text: 'any character except a newline (unless the s flag is set)' }); i += 1; continue }
    push({ type: 'literal', raw: c, text: `the literal character "${c}"` })
    i += 1
  }
  return tokens
}

export function describeGroupStart(kind, name) {
  switch (kind) {
    case 'capture': return 'start of capture group'
    case 'named-capture': return `start of named capture group "${name}"`
    case 'non-capture': return 'start of a non-capturing group (used only for grouping)'
    case 'lookahead': return 'start of a positive lookahead (must be followed by this)'
    case 'neg-lookahead': return 'start of a negative lookahead (must NOT be followed by this)'
    case 'lookbehind': return 'start of a positive lookbehind (must be preceded by this)'
    case 'neg-lookbehind': return 'start of a negative lookbehind (must NOT be preceded by this)'
    default: return 'group'
  }
}