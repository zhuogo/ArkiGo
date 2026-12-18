<h1 align="center">ArkiGo</h1>

<p align="center"><strong>为 AI 编程项目维护一份可浏览、可追溯的设计</strong></p>

<p align="center">
  你在离线路线图上看需求、模块和流程。<br>
  AI 开工前读取相关规则和验收，做完回写代码位置和测试结果。
</p>

<p align="center">
  <a href="#开始使用">快速安装</a> ·
  <a href="https://github.com/zhuogo/ArkiGo/releases/latest/download/index.html">下载离线演示</a> ·
  <a href="https://skills.sh/zhuogo/arkigo/arkigo">在 skills.sh 查看</a>
</p>

## 开始使用

```sh
npx skills add zhuogo/ArkiGo --skill arkigo -g
```

使用 Node.js 20.19 或更高版本。安装时选择你的 AI 编程助手，例如 Codex 或 Claude Code。全局安装后，各项目都可以调用 ArkiGo。[手动安装](skills/arkigo/README.md#手动安装)

从源码版 2.3.0 起，ArkiGo 支持按任务查找设计、追溯决定和记录经验，设计格式仍为 `arkigo/2`。在技能目录运行 `node scripts/arkigo.mjs version`，确认 `features` 包含 `knowledge-v1` 后即可使用。

<a href="https://github.com/zhuogo/ArkiGo/releases/latest/download/index.html">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/arkigo-map-dark.jpg">
    <img src="docs/assets/arkigo-map-light.jpg" alt="ArkiGo 的离线路线图，展示协作者、五个模块和模块之间的关系。点击下载演示。" width="1440">
  </picture>
</a>

## 在项目里试一次

安装后，在项目目录里打开一个新的 AI 对话。已有代码时，可以先让 AI 整理项目。

> 用 ArkiGo 梳理这个项目。沿现有代码画出主要模块和流程，标出依据的文件，把需要我确认的问题列出来。

想从零开始，可以请 AI 整理目标、范围和主流程。要继续开发，可以请 AI 先读对应模块的规则和验收，再实现并回写结果。

生成后，双击项目里的 `docs/arkigo/index.html`。点击模块看职责和关联文件，沿地图上的连线找依赖，也可以按标题、内容或代码依据查找。确认待定问题后，在对话里把决定告诉 AI。

![离线路线图打开模块详情，显示模块作用和可复制的关联文件路径](docs/assets/arkigo-detail.jpg)

## 设计怎么跟着代码更新

项目在 `docs/arkigo/` 维护一份设计。`project.json` 保存项目身份，`objects/<id>.json` 保存一个稳定对象及其发出的关系。多人可以分别修改不同的规格、模块和接口。打开规格能看到目标、边界和验收结果，也能沿正文引用查到哪些对象引用了它。

把设计源、`history/`、`assets/` 和可选的共享布局与代码一起提交。新检出项目后运行一次 `render`，此后写入会自动更新本地 `index.html`。不要提交页面、锁、个人缓存或交换用的临时快照。

| 时机 | ArkiGo 提供什么 |
| --- | --- |
| 开工前 | `context --task "调整退款审核"` 找到决定、经验与验收，用 `query --trace <id>` 看来源和依赖。 |
| 交接 | 用 [learn 和 confirm-lesson](skills/arkigo/references/format.md#经验与决策) 分开提议和确认，`history --id <id>` 追查改动。 |
| 做完后 | `change` 记录代码位置、实际验收结果和你确认的决定。 |
| 验收标准变动后 | 原结果标为待复验，保留历史。按新标准重测后回写结果。 |
| 代码变动后 | `verify` 检查实现依据、来源和验收文件，提示哪些验收需要重跑。 |

路线图用带勾和虚线圆圈表示依据在生成时的核对状态。点开详情可查看具体文件。

## 升级与维护

已有 `arkigo/2` 单文件设计时，在项目根目录执行一次迁移。先试跑，再核对两次返回的 `rev` 一致。

```sh
node <技能目录>/scripts/arkigo.mjs migrate --dry-run
node <技能目录>/scripts/arkigo.mjs migrate
```

迁移保留历史、布局、媒体和规范内容指纹，完成后移除旧 `design.json`。重复运行安全。若页面已被 Git 跟踪，用 `git rm --cached docs/arkigo/index.html` 停止跟踪并保留本地页面。[对象冲突、三方合并和嵌入方式](skills/arkigo/references/commands.md#迁移与交换)

从 1.x 升级时，可以让 AI 用旧 `canvas.json` 整理出 `arkigo/2` 格式的设计，再核对原先的规则和流程。

[发行说明](https://github.com/zhuogo/ArkiGo/releases/latest) · [维护说明](skills/arkigo/README.md) · [Skill 指引](skills/arkigo/SKILL.md) · [MIT 许可证](LICENSE)
