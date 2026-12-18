# 命令

下文的 `arkigo` 指 `node <本技能目录>/scripts/arkigo.mjs`。

## 共同约定

- **目录**：程序从当前目录向上找 `docs/arkigo/project.json`。设计放在别处时用 `--dir <设计目录>` 指定，指向的是放 `project.json` 的那个目录。项目根是设计目录向上最近的 Git 仓库根；命令里和设计里的路径都相对项目根。
- **输出**：单行 JSON，写到标准输出；`context` 和 `export md` 输出 Markdown，`render --embed` 输出 HTML。
- **出错**：错误是单行 JSON，写到标准错误，形如 `{ "ok": false, "code": "…", "message": "…" }`。
- **退出码**：0 成功；1 内容问题（校验失败、`verify` 发现需要复查、`check --strict` 有提醒）；2 用法或读写错误；3 版本冲突。
- **输出上限**：分页命令默认最多返回 20 项、12,000 字节。输出里的 `total` 是总数，`omitted` 为真表示还有没返回的，用 `--offset <nextOffset>` 继续读；`--limit`（1 到 100）和 `--max-bytes`（1024 到 65536）可以调整。没读完时不要当作「设计里没有」。
- **版本**：`rev` 是设计内容的指纹，内容一变就变。
- 未知参数和重复参数会直接报错。

## `version`

```bash
arkigo version
```

输出版本号、可读设计格式 `formats`、Node 版本、技能目录和 `dependencies.ajv`。`ajv` 为 `false` 时在技能目录执行一次：

```bash
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
```

## `init`

```bash
arkigo init --id shop --title "小店"
```

在当前目录建立 `docs/arkigo/`（`project.json`、`objects/`、`history/`、`assets/`、`index.html`），设计里只有一个 `system` 对象，`id` 就是 `--id`。同时把一段项目规则写进项目根的 `AGENTS.md`（没有就创建；有 `CLAUDE.md` 时也写入），告诉以后在这个项目里工作的 AI：改代码前先读设计，改完后回写。这段规则用 `<!-- arkigo:start -->` 和 `<!-- arkigo:end -->` 包住，重复执行只更新这一段。不想改这两个文件时加 `--no-rules`。

## 迁移与交换

```sh
arkigo migrate --dry-run
arkigo migrate
arkigo export json > /tmp/base.json
# 在另一个副本编辑后，从那个副本导出 /tmp/other.json
arkigo diff /tmp/other.json
arkigo import --input /tmp/other.json --ancestor /tmp/base.json --dry-run
arkigo import --input /tmp/other.json --ancestor /tmp/base.json --by reviewer --reason "合并验收与接口更新"
```

- `migrate` 校验旧的 `arkigo/2` 单文件，将身份写入 `project.json`，按对象 ID 将 `{object, relations}` 写入 `objects/<id>.json`。关系跟随发出方，包含其步骤。成功后删除 `design.json`，保留历史、资产和共享布局。已有新设计可重复运行。新旧存储同时存在时停止，避免覆盖。已有规则只更新标记内文字，`--no-rules` 跳过更新。
- `export json` 通过标准输出返回完整的 `{ok, rev, design, objectRevs}`。原始设计为 `{format:"arkigo/2", id, title, objects, relations}`。项目与各对象记录分别使用规范 JSON 的 SHA-256 前 12 位小写十六进制值。交换不包含推导边、页面、历史、布局、个人设置或缓存。图片另行复制到目标的 `assets/` 后再导入。
- `import --input <文件或 ->` 和 `diff <文件>` 接受原始设计或带 rev 的包，校验版本、指纹和完整引用。空目录可直接导入，`--no-rules` 跳过项目规则。已有设计使用 `--base <当前本地rev>` 显式整份替换，包括项目身份。需要保留本地修改时使用 `--ancestor <共同基线文件>`。两者同时给出时还会校验本地 rev。
- 三方合并以稳定 ID 和出边为单元。分歧修改、删除与修改冲突或合并后出现断链时，退出码 3，检查 `conflicts` 与 `errors`，确认后重新生成输入。无变化时不写历史。文件损坏、格式不兼容、错误指纹或无效设计会被拒绝。所有交换快照都应在项目设计目录之外临时保存。
- 同一目录并行修改，先用 `query --id` 读取 `objectRev`，把要改的对象版本保存为 `{"order":"0123456789ab"}`，也可使用导出包中的完整 `objectRevs` 值。给 `change` 加 `--object-base <该文件>`。新增对象的版本省略或用 null。所有受影响的已有记录都需带版本，包括级联删除和验收转为待复验的记录。其他对象变化不影响写入。

## `query`

```bash
arkigo query                                   # 目录：项目、各类型数量、未决数量、两层对象
arkigo query --id order.refund                 # 对象版本、完整对象、关系、双向引用和下级摘要
arkigo query --search "退款"                    # 全文搜索，结果带命中的字段路径
arkigo query --type rule --under order         # 筛选，条件可以组合
arkigo query --status proposed
arkigo query --implementation stale
arkigo query --field order.refund /body/steps/3/failure
```

- `--id` 的输出里，`items` 每项带 `role`：`object` 是对象本身，`relation` 是一条关系，`child` 是一个直接下级。
- `--search` 搜索 `id`、标题、摘要、`body`、内容块和依据。同一个对象在几处命中就出现几次，`path` 指出是哪个字段。
- `--implementation` 可取 `planned`、`partial`、`implemented`、`unknown`（没有核对过）、`stale`（依据文件变了或不见了）。
- `--field` 的第二个参数是 JSON 指针：用 `/` 分隔，数组用下标（从 0 开始）。它和 `update` 的路径写法不同。

## `context`

```bash
arkigo context order.refund
```

输出实现这个对象所需的材料（Markdown）：对象全文、它在树里的位置和项目的目标范围、直接下级、约束它的规则、验证它的验收、它读写的数据和调用的接口、卡住它的未决问题、已记录的实现依据。默认最多 24,000 字节，`--max-bytes` 可调；放不下的部分列在末尾的省略清单里，需要时用 `query --id` 读。

写代码前用它，比自己一次次 `query` 拼材料更全，也不会漏掉规则和未决问题。

## `change`

```bash
arkigo change --reason "补充退款失败时的处理" --ops ops.json
arkigo change --reason "…" --ops - < ops.json          # 从标准输入读
arkigo change --reason "…" --ops ops.json --dry-run     # 只校验，不写入
arkigo change --reason "…" --ops ops.json --base 4c6a1a2f9e57
arkigo change --reason "…" --ops ops.json --by "向阳"
arkigo change --from-decisions decisions.json --reason "用户在页面上拍板"
```

修改项的写法见 [format.md](format.md#修改项)。一组修改要么全部写入，要么完全不写。成功时：

```json
{ "ok": true, "rev": "新版本", "base": "原版本", "applied": 3, "changed": ["order.refund"],
  "history": "docs/arkigo/history/….json", "warnings": [], "page": { "ok": true, "path": "docs/arkigo/index.html" } }
```

- 每次写入都会在 `history/` 留一条记录，并重新生成页面。
- `warnings` 是这次改动新带来的提醒，改动之前就有的不重复列出；要看全部用 `check`，含义也见下文 `check`。提醒不阻止写入。
- `--by` 记录是谁改的，默认 `ai`。替用户记录他的决定时写用户的名字。
- `--base` 写你读设计时看到的 `rev`。设计在那之后被改过时，命令以退出码 3 拒绝（`BASE_CONFLICT`）：重新读取，确认你的修改仍然成立，再写。
- `--from-decisions` 应用旧版离线页导出的决定，用法见 [loop.md](loop.md#用户确认之后)。

校验失败时（退出码 1）：

```json
{ "ok": false, "code": "VALIDATION_FAILED", "errors": [
  { "code": "BRANCH_WHEN_REQUIRED", "id": "order.refund", "path": "/objects/2/body/transitions/0/when", "message": "Branch requires a condition." } ] }
```

每条错误指出对象和字段。改正修改项后重新执行，不要绕过程序去改文件。

| 常见错误 | 原因与处理 |
| --- | --- |
| `SCHEMA_INVALID` | 字段名、类型或取值不符合格式。对照 [format.md](format.md) |
| `ID_DUPLICATE`、`PARENT_NOT_FOUND`、`PARENT_CYCLE` | `id` 重复；上级不存在；归属成环 |
| `STEP_UNREACHABLE`、`STEP_NO_EXIT`、`BRANCH_WHEN_REQUIRED`、`STEP_NOT_FOUND` | 流程里有走不到的步骤；非终点步骤没有出口；分支没写条件；引用的步骤不存在 |
| `REFERENCE_NOT_FOUND` | 文字里的 `[[…]]` 指向不存在的对象或步骤 |
| `RELATION_ENDPOINT_NOT_FOUND`、`RELATION_ENDPOINT_TYPE`、`RELATION_DUPLICATE` | 关系的端点不存在；端点类型不符合该关系的限制；关系已存在 |
| `REMOVE_REFERENCED` | 要删的对象有下级或还被指向。改用 `retire`，或确认后加 `cascade` |
| `EVIDENCE_MISSING` | 实现依据的文件不存在。路径要相对项目根 |
| `ASSET_MISSING` | 图片不在 `docs/arkigo/assets/` 里 |
| `OP_INVALID` | 修改项本身不成立，例如对验收用 `implement`，或用 `update` 改 `implementation` |

`query`、`check`、`verify` 和 `export md` 的 `--under` 包含指定对象本身、各层下级，以及通过 `verifies` 验证这些对象或流程步骤的验收。多条关系命中同一验收只收一次。`context` 也按这个范围收集验收。

## `check`

```bash
arkigo check
arkigo check --under order
arkigo check --strict        # 有提醒时退出码 1
```

列出设计里值得看一眼的地方。它只列清单，不打分，也不替你判断该不该改。

| 提醒 | 情况 | 通常怎么办 |
| --- | --- | --- |
| `SYSTEM_INCOMPLETE` | 项目缺用户、目标或范围 | 补上；不知道就问用户 |
| `THIN_MODULE` | 模块没有职责也没有下级 | 写清它负责什么，或删掉这个空壳 |
| `FLOW_NO_FAILURE` | 流程没有任何一步说明失败时怎么办 | 找出会失败的步骤，写 `failure` |
| `VERIFICATION_STALE` | 标准已变，旧结果待复验 | 按新标准执行，回写实测结果 |
| `ACCEPTANCE_UNLINKED` | 缺少明确验证目标 | 用 `verifies` 指定目标 |
| `VERIFICATION_EVIDENCE_MISSING` | 本地验收证据文件缺失 | 检查项目根目录和文件位置，恢复证据或重新验证并记录 |
| `SPEC_NO_ACCEPTANCE` | 规格缺少验收 | 写可执行的验收并连接到规格 |
| `RULE_NO_ACCEPTANCE` | 规则没有验收指向它 | 加一条验收并用 `verifies` 连上 |
| `OPEN_DECISION` | 有未决的待定项 | 等用户定，不要替他选 |
| `ACCEPTED_BUT_BLOCKED` | 已接受的对象被未决问题卡住 | 先让用户定那个问题，再实现 |
| `SUMMARY_LONG` | 摘要超过 90 个字符 | 缩短，细节移进 `body` |
| `NO_SOURCE` | 来源是代码或文档，但没有依据 | 补 `sources` |
| `UNUSED_ENTITY`、`UNUSED_INTERFACE` | 没有关系指向这个数据或接口 | 补上谁读写、谁调用它 |
| `NOT_CHECKED` | 可实现的对象没有实现情况 | 核对代码后用 `implement` 写入；还在设计阶段时可以先不管 |
| `STALE_EVIDENCE` | 实现依据的文件变了或不见了 | 见 [loop.md](loop.md#代码变了之后) |

## `verify`

```bash
arkigo verify
arkigo verify --under order
arkigo verify --since HEAD~5
```

逐条检查实现依据指向的文件：`ok` 没变，`changed` 内容变了，`missing` 文件不见了，`unrecorded` 没有记录过指纹。`sources` 和 `verification.evidence` 里的 `file` 只检查文件是否存在。验收文件行的 `of` 是 `verification`，验收节点行的 `of` 是 `acceptance`，其 `state` 是 `unknown`、`passed`、`failed` 或 `stale`。即使没有文件也能看到验收节点。`--since` 另外标出自那个提交以来被改动过的依据文件。

有 `changed`、`missing` 或待复验 `stale` 时退出码是 1，结果写在标准错误（`code` 为 `EVIDENCE_STALE`）。这不是命令执行失败，而是它要告诉你的结果：这些对象需要对照代码复查。文件变了不等于设计过时了，程序判断不了这一点，要你读代码。

## `history` 与 `diff`

```bash
arkigo history                       # 变更记录，新的在前：时间、谁、原因、改了几处
arkigo history --show d10b724f7ec4   # 一条记录的字段级改动，参数是文件名或 rev
arkigo diff /tmp/other.json       # 当前设计与另一份文件的字段级差异
```

`diff` 的每条差异里，`before` 是当前设计，`after` 是另一份文件。用它比较两个分支、或备份与现状。

## `render`

```bash
arkigo render
arkigo render --editor vscode        # 或 cursor
```

校验并重新生成 `docs/arkigo/index.html`。`change` 已经会自动生成，需要单独执行的情况是：代码变了，想让页面上的依据核对结果跟上；或者想让页面里的文件路径能点开编辑器（`--editor`）。输出里的 `evidence` 是四种核对结果各有多少条。

带 `--editor` 生成的页面里有本机的项目绝对路径，只适合本机使用，之后 `change` 自动生成时会沿用这个设置。本地页面不进版本库。

`render --embed` 输出独立 HTML 到标准输出，不改本地文件，也不携带编辑器根路径。常用图片内联，宿主可设置 `iframe.srcdoc`，使用 `sandbox="allow-scripts"`。同源可访问的页面可调用 `window.arkigoCanvas.open("order")` 跳转，未知 ID 返回 false。普通文件的深链接使用 `#/map/<对象ID>` 或 `#/flow/<流程ID>#<步骤ID>`。

## `export md`

```bash
arkigo export md
arkigo export md --under order --out docs/order.md
```

按阅读顺序导出 Markdown，流程和状态流转画成 Mermaid 图。`--out` 的路径必须在项目里。导出的文件是给别处用的副本，不要改它再指望设计跟着变。

## `layout`

```bash
arkigo layout import layout.json     # 导入用户在页面上拖好后导出的位置
arkigo layout reset                  # 清空，回到自动排布
```

位置存在 `docs/arkigo/layout.json`，只影响地图上卡片摆在哪里，不是设计内容。你不需要也不应该手写坐标。

## `install`

```bash
arkigo install --user                # 装到 ${CODEX_HOME:-~/.codex}/skills/arkigo
arkigo install <目标目录>
```

把本技能复制到目标目录，并输出接下来要在那里执行的依赖安装命令。

## 任务和追溯

```sh
arkigo version
arkigo context --task "调整已发货订单的退款审核" --under order --max-bytes 6000
arkigo query --trace order --depth 3 --direction both --via governed_by,verifies,parent
arkigo query --trace order --type lesson --state current
arkigo query --origin code --state stale
arkigo history --id order.refund
arkigo history --id order.refund --show d10b724f7ec4
```

先检查 features 含 knowledge-v1。任务模式与按 ID 取材料互斥。按中文相邻字对和英文词匹配，标题和 ID 优先，最多取六个主要匹配，沿归属、约束、依赖和验收关系补充三跳内的内容。可选 --under 收窄范围。默认 24000 字节，可调至 1024–65536。匹配只是线索，核实 ID、来源和适用条件，有省略时用 query --id 补读。低相关或有争议时请用户确认。

--trace 从起点按最短路径遍历，默认双向三跳。--depth 取 1–12，--direction 取 in、out、both。--via 可选逗号分隔的关系类型，另支持 parent（子到父）、reference、supersedes、conflicts。--type 和 --state 只筛选结果，保留中间跳。每项带路径、出处和文件状态，含推导的验收关联。可用 --offset 翻页。--type lesson 只查经验，rule 仍含经验。

--origin 支持 user、doc、code、ai。--state 支持 current、proposed、pending、stale、open、conflict、superseded、retired。query --id 保留原文和状态，history --id 同时查进出关系。只有 current 可作为执行依据。验收的 verification 和实现状态另查。见[经验与决策](format.md#经验与决策)。
