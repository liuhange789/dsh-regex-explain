import { createLogger, registerCommand, registerTool } from './kit/host.js'
import { buildRegex, explainRegex } from './core/regex.js'
import { formatTestResult, safeRegexTest } from './core/safeTest.js'

export const name = 'dsh-regex-explain'
export const inject = ['tools', 'commands']

export function apply(ctx) {
  const log = createLogger(ctx, name)
  const disposers = []

  disposers.push(
    registerTool(ctx, {
      name: 'regex_explain',
      description:
        'Explain a regular expression token by token in plain language: what each part matches, capture groups, ReDoS risk (nested quantifiers) and common pitfalls. Read-only, offline.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['pattern'],
        properties: {
          pattern: { type: 'string', description: 'The regular expression body (without slashes)' },
          flags: { type: 'string', description: 'Flags such as g, i, m, s, u (default empty)' },
        },
      },
      async execute(args) {
        const result = explainRegex(args.pattern, args.flags ?? '')
        log.info(`regex_explain: ${result.tokens.length} tokens, redos=${result.redos.level}`)
        return result.markdown
      },
    }),
  )

  disposers.push(
    registerTool(ctx, {
      name: 'regex_test',
      description:
        'Test a regular expression against sample strings (and optionally a replacement) inside an isolated child process with a hard timeout, so catastrophic backtracking cannot freeze the session.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['pattern', 'samples'],
        properties: {
          pattern: { type: 'string', description: 'The regular expression body' },
          flags: { type: 'string', description: 'Flags (default empty)' },
          samples: { type: 'array', items: { type: 'string' }, description: 'Sample strings to test' },
          replace: { type: 'string', description: 'Optional replacement string to show String.replace() output (supports $1, $&)' },
        },
      },
      async execute(args) {
        const outcome = safeRegexTest(args.pattern, args.flags ?? '', args.samples, args.replace)
        return formatTestResult(args.pattern, args.flags ?? '', outcome)
      },
    }),
  )

  disposers.push(
    registerTool(ctx, {
      name: 'regex_build',
      description:
        'Build a regular expression from a description plus positive examples (must match) and negative examples (must not match), then verify every example and explain the result.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['description'],
        properties: {
          description: { type: 'string', description: 'What the pattern should match, e.g. "invoice numbers like INV-2024-001, case-insensitive"' },
          examples_yes: { type: 'array', items: { type: 'string' }, description: 'Strings that must match' },
          examples_no: { type: 'array', items: { type: 'string' }, description: 'Strings that must NOT match' },
        },
      },
      async execute(args) {
        return buildRegex(args.description, args.examples_yes, args.examples_no).markdown
      },
    }),
  )

  disposers.push(
    registerCommand(ctx, {
      name: 'regex',
      description: 'Explain a regex: /regex /\\d+/i — or test one: /regex test /\\d+/ "a1" "bc"',
      input: '[/pattern/flags] | test /pattern/flags sample1 sample2',
      handler: async (raw) => {
        const text = String(raw ?? '').trim()
        if (!text) throw new Error('Usage: /regex /pattern/flags  (or /regex test /pattern/flags "sample")')
        const testMatch = /^test\s+(.*)$/s.exec(text)
        if (testMatch) {
          const { pattern, flags, rest } = parseLiteralOrFirst(testMatch[1])
          const samples = rest.length ? rest : ['']
          return formatTestResult(pattern, flags, safeRegexTest(pattern, flags, samples))
        }
        const { pattern, flags } = parseLiteralOrFirst(text)
        if (!pattern) throw new Error('Usage: /regex /pattern/flags')
        return explainRegex(pattern, flags).markdown
      },
    }),
  )

  return () => {
    for (const dispose of disposers) {
      try {
        dispose?.()
      } catch {
        // best effort
      }
    }
  }
}

/** Accepts `/pattern/flags` literal syntax, or a bare pattern followed by space-separated samples. */
function parseLiteralOrFirst(input) {
  const text = String(input ?? '').trim()
  const quoted = [...text.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2])
  if (text.startsWith('/')) {
    const end = findClosingSlash(text)
    if (end > 0) {
      const pattern = text.slice(1, end)
      const after = text.slice(end + 1)
      const m = /^([a-z]*)\s*(.*)$/s.exec(after)
      return { pattern, flags: m?.[1] ?? '', rest: quoted.length ? quoted : (m?.[2] ?? '').trim().split(/\s+/).filter(Boolean) }
    }
  }
  const first = text.split(/\s+/)[0] ?? ''
  return { pattern: first, flags: '', rest: quoted.length ? quoted : text.split(/\s+/).slice(1) }
}

function findClosingSlash(text) {
  for (let i = text.length - 1; i > 0; i -= 1) {
    if (text[i] === '/' && text[i - 1] !== '\\') return i
  }
  return -1
}