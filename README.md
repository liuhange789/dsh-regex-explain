# dsh-regex-explain

**Understand any regular expression in seconds — and test it without freezing your machine.**

Paste a regex you found in a codebase or wrote last year. Regex Explain breaks it into tokens, tells you what each part matches, names the capture groups, flags the classic mistakes and warns when the pattern can be attacked with catastrophic backtracking (ReDoS).

- **No config, no API key.** Everything runs offline.
- **Safe testing.** `regex_test` runs your pattern in a short-lived child process with a hard 400 ms timeout, so `(a+)+$` on a hostile string is killed instead of hanging the session.
- **Build from examples.** Give positive and negative examples, get a suggested pattern and a pass/fail table.

## Install

```bash
dsh plugin --profile web add dsh-regex-explain
```

## Tools

| Tool | Input | Output |
| --- | --- | --- |
| `regex_explain` | `pattern`, `flags?` | Token-by-token table, plain-language walk-through, capture groups, ReDoS level, pitfalls |
| `regex_test` | `pattern`, `flags?`, `samples[]`, `replace?` | Per-sample match, matched text, index, `$1` groups, replacement result; timeout-safe |
| `regex_build` | `description`, `examples_yes[]`, `examples_no?[]` | Suggested `/pattern/flags`, verification table, full explanation |

## Commands

```
/regex /^(?<user>[a-z]+)@(\w+)\.com$/i
/regex test /(\d{4})-(\d{2})/ "2026-12" "abc"
```

## What it catches

- Unescaped `.` and greedy `.*` / `.+`
- Patterns that are not anchored with `^…$`
- Alternation precedence (`^a|b$`)
- Case-sensitive character classes without `i`
- Stateful `g` flag with `.test()` / `.exec()`
- Nested quantifiers such as `(a+)+`, `(a*)*`, and repeated alternation groups → ReDoS **HIGH / MEDIUM / NONE**

## Example

```
## /^(?<user>[a-z]+)@(\w+)\.com$/i

### How to read it
1. `^` — start of the string (or line with the m flag)
2. `(?<user>` — start of named capture group "user"
3. `[a-z]` — any single character in the set [a-z]
4. `+` — 1 or more times, greedily (as many as possible)
...
### ReDoS risk: NONE
```

## Safety

- Pattern execution happens in a child Node process with `timeout` + `SIGKILL`; nothing is `eval`'d in the agent process.
- Zero dependencies, no network, no telemetry.

If Regex Explain saved you a debugging session, ⭐ [github.com/liuhange789/dsh-regex-explain](https://github.com/liuhange789/dsh-regex-explain)

MIT © liuhange