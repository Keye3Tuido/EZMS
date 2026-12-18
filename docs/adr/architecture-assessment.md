# ADR: architecture assessment of ezms

Status: maintained by cleararch. Sections 1-3 are regenerated from the code on every check; section 4 holds the decisions agents and people recorded with arch_record_decision.

## 1. Context

52 rules assessed: info 19, pass 22, review 6, warn 5.

## 2. Results

| Rule | Kind | Status | Finding |
|---|---|---|---|
| DEP-01 | auto | pass | dependencies point inward |
| DEP-02 | auto | pass | no dependency cycles |
| DEP-03 | auto | pass | no outward dependency; control flow outward goes through inner interfaces |
| DEP-04 | auto | pass | inner layers do not construct outer types |
| DEP-05 | auto | pass | inner layers use no forbidden libraries |
| DEP-06 | measure | info | inner layers depend on abstractions or entities |
| DEP-07 | auto | pass | no signature in an inner layer uses an outer-layer type |
| DEP-08 | auto | pass | public entries are respected |
| DEP-09 | auto | pass | adapters do not depend on frameworks implementations |
| DEP-10 | auto | pass | no framework base classes or annotations inside |
| DEP-11 | semantic | review | judged per change; see section 4 |
| CMP-01 | semantic | review | judged per change; see section 4 |
| CMP-02 | measure | info | 28 of 200 frequently co-changing file pairs cross component boundaries |
| CMP-03 | measure | info | no interface has 8 or more methods |
| CMP-04 | measure | warn | release metadata: none |
| CMP-05 | measure | info | 17 components; changes often span components: consider grouping by change (CCP) |
| CMP-06 | semantic | review | judged per change; see section 4 |
| MET-01 | auto | pass | dependencies point at more stable components |
| MET-02 | measure | info | stability and abstractness per component |
| MET-03 | auto | pass | every component has D <= 0.3 |
| MET-04 | measure | info | no component has both I and A |
| MET-05 | auto | pass | no changing component in the zone of pain |
| MET-06 | auto | pass | no component in the zone of uselessness |
| MET-07 | measure | info | no saved release metrics yet (saved automatically at tagged commits) |
| CLS-01 | semantic | review | judged per change; see section 4 |
| CLS-02 | auto | warn | 3 type switches in inner layers |
| CLS-03 | semantic | review | judged per change; see section 4 |
| CLS-04 | measure | warn | 1 module-level or static mutable variables in inner layers |
| STR-01 | measure | info | 0 of 15 component names are technical rather than business terms |
| STR-02 | auto | pass | 0 components declare a public entry; none is bypassed |
| STR-03 | measure | info | no build targets found; boundaries are not enforced by the build |
| STR-04 | auto | pass | every source file belongs to a component |
| BND-01 | measure | info | view and driver files are thin |
| BND-02 | semantic | review | judged per change; see section 4 |
| BND-03 | auto | pass | no SQL text in inner layers (ORM libraries are checked by DEP-05) |
| BND-04 | measure | warn | main holds 0 types and 64 branches |
| BND-05 | measure | info | 0 partial boundaries (interface and its only implementations in one component) |
| TST-01 | auto | pass | production code does not depend on tests |
| TST-02 | measure | info | 17 test files exercise inner layers directly, 22 go through outer layers |
| TST-03 | measure | warn | 0 test references to component internals, 3 tests coupled to 8 or more production files |
| TST-04 | auto | pass | no test-support code inside production components |
| TST-05 | measure | info | 0 inner components have no tests; 0 platform ties in inner layers |
| EMB-01 | auto | pass | hardware headers only in the platform layer |
| EMB-02 | auto | pass | operating-system headers only in the platform layer |
| EMB-03 | auto | pass | no platform conditionals in inner layers |
| EMB-04 | auto | pass | no chip-specific extensions outside the platform layer |
| DEC-01 | measure | info | architecture debt: 0 baselined problems, 0 exceptions |
| DEC-02 | measure | info | external libraries per layer; inner layers use 0 |
| DEC-03 | measure | info | change rate per component (boundaries belong between different rates) |
| DEC-04 | measure | info | 0 interfaces are neither implemented nor used; 0 have one implementation; 0 are used but implemented structurally or not at all |
| DEC-05 | measure | info | 1 deployable units found |
| DEC-06 | measure | info | decoupling mode: source-level (one deployable) |

## 3. Metrics and features for decisions without a single answer

### DEP-03

no outward dependency; control flow outward goes through inner interfaces

```json
{
  "inner_abstractions": 0,
  "inner_abstractions_implemented_outside": 0,
  "outward_dependencies": 0
}
```

### DEP-06

inner layers depend on abstractions or entities

```json
{
  "cross_component_dependencies_from_inner_layers": 25,
  "on_concrete_only": 0
}
```

### CMP-02

28 of 200 frequently co-changing file pairs cross component boundaries

```json
{
  "co_changing_pairs": 200,
  "pairs_across_components": 28,
  "pairs_within_components": 172,
  "window_days": 90
}
```
- features/game/controller.js + index.html: 13 commits together (100%)
- board/view.js + index.html: 11 commits together (92%)
- engine/index.js + index.html: 8 commits together (100%)
- index.html + shell/feedback.js: 8 commits together (100%)
- engine/generation/ranking.js + index.html: 7 commits together (70%)
- features/game/pure.js + index.html: 7 commits together (78%)
- app.js + board/view.js: 6 commits together (50%)
- app.js + features/game/pure.js: 6 commits together (67%)
- engine/inference/verify.js + index.html: 6 commits together (100%)
- features/generation/controller.js + index.html: 6 commits together (100%)

### CMP-03

no interface has 8 or more methods

```json
{
  "interfaces": 0,
  "max_methods": 0,
  "wide_interfaces": 0
}
```

### CMP-04

release metadata: none

```json
{
  "change_log": false,
  "found": [],
  "version_file": false
}
```
- To decide: If other projects reuse this code, add a version and a change log.

### CMP-05

17 components; changes often span components: consider grouping by change (CCP)

```json
{
  "co_changes": 200,
  "components": 17,
  "cross_component_co_changes": 106,
  "files_per_component": {
    "android": 9,
    "board": 8,
    "engine": 12,
    "engine-constraints": 5,
    "engine-cores": 13,
    "engine-generation": 11,
    "engine-inference": 8,
    "features-editor": 6,
    "features-game": 8,
    "features-generation": 6,
    "features-marking": 4,
    "features-proof": 20,
    "features-seed": 5,
    "features-selection": 7,
    "root": 1,
    "shell": 6,
    "worker": 3
  }
}
```

### MET-02

stability and abstractness per component

```json
{}
```

### MET-04

no component has both I and A

```json
{
  "mean": null,
  "outliers": [],
  "variance": null
}
```

### MET-07

no saved release metrics yet (saved automatically at tagged commits)

```json
{
  "saved": []
}
```

### CLS-04

1 module-level or static mutable variables in inner layers
- engine/junction-table.js:12 module variable junctionTable
- To decide: Can each be passed in or made immutable? If shared state is needed, keep it in one component.

### STR-01

0 of 15 component names are technical rather than business terms

```json
{
  "component_names": [
    "android",
    "board",
    "constraints",
    "cores",
    "editor",
    "engine",
    "game",
    "generation",
    "inference",
    "marking",
    "proof",
    "seed",
    "selection",
    "shell",
    "worker"
  ],
  "technical": [],
  "technical_ratio": 0.0
}
```

### STR-02

0 components declare a public entry; none is bypassed

```json
{
  "components": 17,
  "components_with_public_entry": []
}
```

### STR-03

no build targets found; boundaries are not enforced by the build

```json
{
  "targets": 0
}
```

### BND-01

view and driver files are thin

### BND-04

main holds 0 types and 64 branches

```json
{
  "branches": 64,
  "main_files": 1,
  "types": 0
}
```
- To decide: Is everything in main object creation, configuration and start-up? Move business logic inward.

### BND-05

0 partial boundaries (interface and its only implementations in one component)

### TST-02

17 test files exercise inner layers directly, 22 go through outer layers

```json
{
  "test_files": 66,
  "test_only_inner_layers": 17,
  "tests_through_outer_layers": 22
}
```
- To decide: Do business-rule tests call use cases directly, without UI, database or framework?

### TST-03

0 test references to component internals, 3 tests coupled to 8 or more production files

```json
{
  "tests_coupled_to_many_files": 3,
  "tests_using_internals": 0
}
```
- test/proof-panel/helpers.cjs: depends on 13 production files
- test/engine/outward-growth.test.cjs: depends on 8 production files
- test/engine/difficulty.test.cjs: depends on 12 production files

### TST-05

0 inner components have no tests; 0 platform ties in inner layers

```json
{
  "inner_components": [
    "board",
    "engine",
    "engine-constraints",
    "engine-cores",
    "engine-generation",
    "engine-inference",
    "shell",
    "worker"
  ],
  "platform_ties_in_inner": 0,
  "without_tests": []
}
```

### DEC-01

architecture debt: 0 baselined problems, 0 exceptions

```json
{
  "baseline_debt": 0,
  "exceptions": 0,
  "expired_exceptions": 0
}
```

### DEC-02

external libraries per layer; inner layers use 0

```json
{
  "?": [
    "functools",
    "hashlib",
    "http",
    "json",
    "node:assert",
    "node:child_process",
    "node:fs",
    "node:os",
    "node:path",
    "node:test",
    "node:timers",
    "node:url",
    "node:vm",
    "os",
    "pathlib",
    "subprocess",
    "tempfile",
    "threading",
    "unittest",
    "zipfile"
  ],
  "frameworks": [
    "android",
    "com",
    "java"
  ]
}
```

### DEC-03

change rate per component (boundaries belong between different rates)

```json
{
  "commits_per_component": {
    "android": 6,
    "board": 18,
    "engine": 17,
    "engine-constraints": 5,
    "engine-cores": 3,
    "engine-generation": 12,
    "engine-inference": 15,
    "features-editor": 2,
    "features-game": 26,
    "features-generation": 9,
    "features-marking": 7,
    "features-proof": 14,
    "features-seed": 1,
    "features-selection": 5,
    "root": 130,
    "shell": 8,
    "worker": 1
  },
  "window_days": 90
}
```

### DEC-04

0 interfaces are neither implemented nor used; 0 have one implementation; 0 are used but implemented structurally or not at all

```json
{
  "interfaces": 0,
  "unused": 0,
  "used_without_explicit_implementation": 0,
  "with_one_explicit_implementation": 0
}
```

### DEC-05

1 deployable units found

```json
{
  "deployable_units": [
    "android"
  ]
}
```

### DEC-06

decoupling mode: source-level (one deployable)

```json
{
  "build_targets": 0,
  "components": 17,
  "decoupling_mode": "source-level (one deployable)"
}
```

## 4. Recorded decisions

- **DEP-11** (2026-12-16, agent): 保留现状。board/zoom.js 的 instanceof Element/Node 是浏览器事件目标的类型守卫，engine/inference/hint.js 的 instanceof Set 是参数归一化，均非按类型分派的业务分支。 Reason: 三处各自独立，没有在多处重复同一条件，不需要多态扩展点。
- **CMP-01** (2026-12-16, agent): 安卓壳文件方法多但只服务同一类请求方（安卓 App 外壳：页面承载、站点缓存、APK 更新），本次不拆分。 Reason: 本次改动不涉及 android/；拆分属于独立重构，需用户另行决定。
- **CLS-04** (2026-12-16, agent): engine/junction-table.js 的 junctionTable 是脚本生成的只读常量表，不是可变共享状态，保留。 Reason: 由 scripts/build-junction-table.cjs 生成，运行时不写入。
- **CLS-01** (2026-12-16, agent): 在 board/view.js 增加 celebrate 并在 mount 中清除通关效果，是必要的修改。 Reason: 通关效果要给每个棋格设置到中心的距离，并在换局时清除；棋格按钮和 mount 都只在 board/view.js 里，另做插件只能重复遍历同一组按钮，还要另外挂接换局时机。
- **CLS-01** (2026-12-16, agent): Editing the three engine files in place was necessary; the changes are internal hot-loop optimizations of existing algorithms, not new behaviour that could be a plugin. Reason: Numeric state keys in transferCounts, early span cutoff in weightedProof.combine, and array-indexed rows plus resumable variable scan in minimumProof. Generated boards for 12 size/level/seed cases are byte-identical to before; 435 node tests pass.
- **CLS-01** (2026-12-16, agent): The new tree transfer is a separate module (engine/constraints/tree.js); the three edited files only register it in the assembly, worker source list and classification fallback order, which cannot be done without editing them. Reason: Tree transfer matches transferCounts cell for cell on 400 small and 17 wide contexts; 12 end-to-end generation cases produce identical boards; 444 node tests pass.
- **CLS-01** (2026-12-16, agent): Edited board/view.js render() directly to update the two anm HUD counters. Reason: The values (remaining mines, flag count) are already computed in render() from the same state as #remaining; a separate plugin would duplicate that state read for a 4-line change.
- **CLS-01** (2026-12-16, agent): Edited board/view.js in place: celebrate() already lived there, and the change only removes the per-cell --d assignment so the effect targets the whole board. Reason: No new extension point needed. The visual part moved to a ::after rule in styles/motion.css; the view only toggles the 'celebrating' class.
- **CLS-01** (2026-12-16, agent): Edited board/view.js in place: celebrate() already lived there, and the change only writes per-cell position data (--d, --ux, --uy) for the board-level ripple. Reason: No new extension point needed. The wave is driven by one board-level CSS animation in styles/motion.css; the view only writes each cell's position and toggles the 'celebrating' class.
- **CLS-01** (2026-12-16, agent): Edited board/view.js to take an injected ripple and call it from celebrate() and mount(); the water effect itself was added as a new module instead of growing the view. Reason: The ripple logic lives in the new board/ripple.js, injected into the view like the overlays. view.js only calls ripple.play() and ripple.stop().
- **CLS-01** (2026-12-16, agent): Edited board/view.js in place to drop the injected ripple and write per-cell --d for the CSS spread pulse. Reason: celebrate() already lived in the view; it now only writes each cell's normalized distance and toggles the class. The effect itself is plain CSS in styles/motion.css, and the SVG-filter module was removed.
- **CLS-01** (2026-12-16, agent): Piece construction lives in the new engine/inference/pieces.js; minimum.js and hint.js gained island branches that only run on wide multi-component frontiers, and constraints.js/inference.js/index.js only register or export the pieces. board/view.js was changed by someone else and is not part of this commit. Reason: 446 node tests pass; 12 end-to-end generation cases produce identical boards; new tiled four-island test proves the same first-step minimum as the single island.
- **DEP-11** (2026-12-16, agent): No new type switch was added; hint.js:76 instanceof Set is pre-existing and board/zoom.js is untouched by this change. Reason: The hint.js line moved by one line because of added code above it.
- **CLS-01** (2026-12-17, agent): Island completion lives in the new engine/generation/islands.js; the other engine edits only add the allowed-cell filter to growClues, register the module, record zeroShare in verify, apply the 25% zero cap in ranking/session, call island completions in search and cache per-island minima. board/view.js was changed by someone else and is not part of this commit. Reason: 466 node tests pass; 20×20 default seeds 1–4 produce qualifying island boards with 11–16% zero cells; 50×50 default test passes in about 13 s as before.
- **CLS-01** (2026-12-17, agent): Component-wise classification lives in the new engine/constraints/components.js; the three edited files only register the module and call it first on wide frontiers. Reason: 600 multi-piece positions match whole-board tree classification cell for cell; 21 generation cases identical; 466 node tests pass.
- **CLS-01** (2026-12-17, agent): 问号连接属于既有群岛生成策略，直接在 islands.js 修改；ranking.js 删除错误的问号数量排序；session.js 禁止复用完整数字开局缓存；verify.js 的二部结构排除无数字的问号。无需另加策略接口或复制引擎。 Reason: 保留岛内线索，连接仅使用原始缝隙，最终带 hidden 严格认证；聚焦11项测试通过，真实20×20 seed1在第2轮生成5岛3问号的达标局，zeroShare=0.1325。
- **CLS-01** (2026-12-17, agent): 现有问号准备逻辑复用 hiding 模块并由组装入口导出；playable 只补齐物化雷图与无猜回放的 hidden 传递。生成策略、排序与认证缓存分别在其既有职责内修正，不引入替代引擎或技术接口。 Reason: 编辑器问号操作、种子保存恢复、真实浏览器载入游戏及引擎问号约束合并18项通过；问号始终作为已开安全但无线索，真实数字0不参与求解。
- **CLS-01** (2026-12-17, agent): construct 的 simple 模式复用既有约束保持、环布雷与回溯，只改变外围证明成本及推进排序；search 在原补全入口接入并保留最终认证。其余问号、排序、缓存与物化修改均修正既有职责，组装入口仅导出能力。 Reason: 不复制另一套布雷引擎；原高难路径不被简单外扩抢占。固定首岛、雷数与数字一致性均有领域集成测试；种子仍使用既有Base92压缩器，不引入外部依赖。
- **CLS-01** (2026-12-17, agent): construct 复用原固定邻域和回溯框架，在 simple 模式中修正外圈布雷与候选比较，避免偏好零格批量展开；search 将其提前尝试但保留原最终认证。既有问号、缓存和接口修改沿用各模块职责，无需复制生成引擎。 Reason: 固定种子12×12完成5/8、20×20完成6/8，11局均严格认证通过；原首岛、总雷数、可复现性有回归覆盖。没有新增外部依赖或UI/main业务逻辑；领域集成测试跨模块依赖用于验证真实组装。
- **CLS-01** (2026-12-17, agent): 简单外扩仍在原construct内共享固定邻域与雷数可行性，只在原序列失败时增加确定性密度备选重试；其他现有模块修订保持原职责。无需复制构造器或新增依赖。 Reason: 20×20固定8种子全部外扩成功，30×30 seed3完成并严格认证552步；原路径成功样本保持。高难构造不使用重试分支，回归测试核验原开局和邻域不变。
- **CLS-01** (2026-12-17, agent): construct 保留两条已验证生长序列，仅在失败时新增浅前瞻分支以减少预测分析预算；不改变固定首岛、雷数或最终认证。其余既有模块修改维持先前职责划分。 Reason: 50×50 seed3在新增分支完成，严格认证1519步，未增加开局格；12×12、20×20、30×30已成功样本保留。预算为固定分析/回溯次数，无墙钟终止或零格比例筛选。
- **CLS-01** (2026-12-17, agent): islands内新增安全问号缝组合，单元独立无总雷数验证，search仅在超大普通低峰目标使用该组合循环并禁止角落堆雷回退；construct保留公开约束的外扩与末盘接合，其他修改沿用既有模块职责。 Reason: 实际50×50种子1/2/3/5/6均达标，未降低无猜和难度门槛；35×40也通过。新增回归验证局部总雷数不可偷用、问号缝不提供数字、组合不达标持续搜索而不回退。无新外部依赖，测试直接核验领域逻辑与真实页面。
- **CLS-01** (2026-12-17, agent): 超大普通低峰生成在既有群岛模块组合独立认证的局部结构，按边界真实雷约束择优，保持原雷数预算，搜索模块禁止角落堆雷回退。局部无总雷数可解及整盘原难度认证均保留，其余模块职责不变。 Reason: 最终506项Node测试通过，23项浏览器测试通过；实际50×50多种子在平均>=1.5、多线索>=8%、峰值>=5及原雷数范围内达标，真实零格与连通区域单独统计，不扣问号。无新增外部依赖，复用现有构造/认证接口。
- **CLS-01** (2026-12-17, agent): 直接优化 construct.js 内既有局部组合搜索的去重键与预算前置检查，不增加新接口或替代实现。32条以内采用精确三进制整数，较大输入保留字符串路径。 Reason: 54个局部输入与提交版本输出相同，三组50×50整盘与完整报告哈希一致，506项Node回归通过。没有新依赖、主入口业务逻辑或视图修改。
- **DEP-11** (2026-12-18, agent): 本轮没有新增平台或类型分支；hint.js 的 Set 兼容判断属于原有输入规范化，不复制到生成模块。 Reason: 候选身份修复仅将已存在的 hidden 安全条件纳入排序稳定的去重键。
- **CLS-01** (2026-12-18, agent): construct/islands/search 修改现有布雷策略以移除被否定的角落堆雷和预分块；continuation/session 在原有候选认证与续局扩展点补入布局改进及问号身份。hiding/hint/verify 修正原有难度不降低约束、精确结论状态与诊断说明，插件无法修复原入口的错误。 Reason: 候选语义包括雷图、开局和隐藏数字条件，必须统一会话去重；公开认证不依赖真实雷图替代证明。整体生成质量尚未验收。
- **CLS-01** (2026-12-18, agent): 现有构造、群岛和搜索入口移除被否定策略；续局与会话修正已存在的候选身份及改进入口；hiding/hint/verify 修正旧约束和状态。minimum 在原最小性判定处调用 pieces 的小支持集补证，复用既有依赖顺序，不增加插件或第二套认证入口。 Reason: pieces 承载公开子局面证据，新增后备仅穷尽三元公开条件，包括总雷数；全部分类完整且无固定格才补证。原四线索推导仍是有效上界，固定规模和共享节点预算限制成本。
- **CLS-01** (2026-12-18, agent): 保留现有生成/认证入口并修复其内部语义：构造移除否定的布局策略并跳过公开首岛未变的重复预算失败；群岛/搜索/续局/会话统一现行补全与问号身份；hiding/hint/verify 维持严格条件及准确状态；minimum 调用 pieces 的小支持集精确下界后备。 Reason: 首岛外交换不改变初始数字与总雷数，初始分类未完成时重复计算无收益；回归257降至1且不交付未认证盘。小支持集后备仅全部完整分类后成立，保持原最少线索和难度标准。
