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
| CMP-02 | measure | info | 30 of 200 frequently co-changing file pairs cross component boundaries |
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
| TST-02 | measure | info | 13 test files exercise inner layers directly, 19 go through outer layers |
| TST-03 | measure | warn | 0 test references to component internals, 2 tests coupled to 8 or more production files |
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
  "cross_component_dependencies_from_inner_layers": 24,
  "on_concrete_only": 0
}
```

### CMP-02

30 of 200 frequently co-changing file pairs cross component boundaries

```json
{
  "co_changing_pairs": 200,
  "pairs_across_components": 30,
  "pairs_within_components": 170,
  "window_days": 90
}
```
- features/game/controller.js + index.html: 12 commits together (100%)
- board/view.js + index.html: 10 commits together (91%)
- index.html + shell/feedback.js: 8 commits together (100%)
- app.js + board/view.js: 6 commits together (55%)
- app.js + features/game/pure.js: 6 commits together (86%)
- engine/index.js + index.html: 6 commits together (100%)
- features/game/pure.js + index.html: 6 commits together (86%)
- features/generation/controller.js + index.html: 6 commits together (100%)
- features/proof/formula-view.js + index.html: 6 commits together (67%)
- README.md + features/proof/formula-view.js: 5 commits together (56%)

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
  "cross_component_co_changes": 105,
  "files_per_component": {
    "android": 9,
    "board": 8,
    "engine": 12,
    "engine-constraints": 5,
    "engine-cores": 13,
    "engine-generation": 11,
    "engine-inference": 7,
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

13 test files exercise inner layers directly, 19 go through outer layers

```json
{
  "test_files": 58,
  "test_only_inner_layers": 13,
  "tests_through_outer_layers": 19
}
```
- To decide: Do business-rule tests call use cases directly, without UI, database or framework?

### TST-03

0 test references to component internals, 2 tests coupled to 8 or more production files

```json
{
  "tests_coupled_to_many_files": 2,
  "tests_using_internals": 0
}
```
- test/engine/difficulty.test.cjs: depends on 12 production files
- test/proof-panel/helpers.cjs: depends on 13 production files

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
    "board": 16,
    "engine": 13,
    "engine-constraints": 3,
    "engine-cores": 3,
    "engine-generation": 10,
    "engine-inference": 11,
    "features-editor": 2,
    "features-game": 23,
    "features-generation": 7,
    "features-marking": 7,
    "features-proof": 14,
    "features-seed": 1,
    "features-selection": 4,
    "root": 119,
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
