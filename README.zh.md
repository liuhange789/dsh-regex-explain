# dsh-regex-explain 正则解释器

**几秒钟看懂任何正则表达式，还能安全地测试它，不会卡死机器。**

把从代码里翻出来的、或一年前自己写的正则贴进来：逐 token 拆解含义、列出捕获组、标出经典坑，并检测是否存在灾难性回溯（ReDoS）风险。

- **零配置、零 API Key。** 完全离线。
- **安全测试。** `regex_test` 在独立的子 Node 进程中运行，硬超时 400ms：`(a+)+$` 遇到恶意输入会被直接杀掉，而不是拖死会话。
- **从样例构造。** 给出正例和反例，得到建议正则和逐例通过/失败表。

## 安装

```bash
dsh plugin --profile web add dsh-regex-explain
```

## 工具

| 工具 | 输入 | 输出 |
| --- | --- | --- |
| `regex_explain` | `pattern`、`flags?` | 逐 token 解释表、大白话串联、捕获组、ReDoS 等级、常见坑 |
| `regex_test` | `pattern`、`flags?`、`samples[]`、`replace?` | 每个样例的匹配结果、命中文本、位置、`$1` 分组、替换结果；带超时保护 |
| `regex_build` | `description`、`examples_yes[]`、`examples_no?[]` | 建议的 `/pattern/flags`、校验表、完整解释 |

## 命令

```
/regex /^(?<user>[a-z]+)@(\w+)\.com$/i
/regex test /(\d{4})-(\d{2})/ "2026-12" "abc"
```

## 能发现的问题

- 未转义的 `.`、贪婪的 `.*` / `.+`
- 没有用 `^…$` 锚定的正则
- 分支优先级错误（`^a|b$`）
- 未加 `i` 却按大小写敏感匹配
- 带 `g` 标志的 `.test()` / `.exec()` 状态问题
- 嵌套量词 `(a+)+`、`(a*)*` 与重复分支组 → ReDoS **HIGH / MEDIUM / NONE**

## 安全说明

- 正则执行放在子 Node 进程，超时即 `SIGKILL`；主进程不 `eval` 任何用户输入。
- 零依赖、不联网、无遥测。

如果它帮你省了一次调试，⭐ [github.com/liuhange789/dsh-regex-explain](https://github.com/liuhange789/dsh-regex-explain)

MIT © liuhange