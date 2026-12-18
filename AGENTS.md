<!-- arkigo:start -->
## 项目设计

这个项目的设计只有一份，放在 `docs/arkigo/project.json` 和同目录的 `objects/`，由 ArkiGo 技能管理。需求、模块、流程、规则、数据、接口、界面、验收和还没定的问题都在里面，项目里没有另外的需求文档和设计文档；用户通过 `docs/arkigo/index.html` 浏览路线图。设计和代码对得上，这份设计才有用，所以每次改代码请按下面的顺序做。

- 只有一句需求时先用 ArkiGo 的 `context --task "需求"`，再用 `query --trace <对象id>` 追溯决定、经验与依据。用 `version` 核对 features 含 knowledge-v1。失效、未确认或冲突内容请先核实。讨论、纠错和验收后用 change 的 learn 提议可复用经验，用户确认后再 confirm-lesson。
- 动手之前先读设计。用 arkigo 技能的 `context <对象id>` 取得要改的那部分的材料，里面有它的规则、验收、数据、接口和还没定的问题；不知道对象 id 时先用 `query --search <关键词>` 找。
- 要做的事设计里没有，或者和设计不一致时，先用 `change` 把设计改成要做的样子，再写代码。用户已经明确要求的改动可以改完设计直接开工；你自己提出的改动保持「提议」状态，告诉用户改了什么，等用户认可。
- 写完代码后回写。用 `change` 记录实现情况和代码位置；实际跑过的验收记录结果，没跑过的不要写成通过。
- 被设计里还没定的问题挡住时，停下来问用户，不要替用户选。
- 设计源文件只通过 arkigo 技能的命令修改，不要直接编辑；也不要另写需求文档和设计文档，该写的内容写进设计。
<!-- arkigo:end -->

- 产品位于 `skills/arkigo/`。
- 命令入口为 `node skills/arkigo/scripts/arkigo.mjs`。
- 在 `skills/arkigo/` 下运行 `npm test`。
