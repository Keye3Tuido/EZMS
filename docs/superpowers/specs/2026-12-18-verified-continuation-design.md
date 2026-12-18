# 正式 trace/state continuation 设计

## 意图

为大盘普通档提供可复用的后续推理状态，避免首岛补全只追求一次可推进而造成余区难度稀释，同时保持严格无猜、最少线索证明和现有问号语义。

## 目标

- 只有正式 `verify` 生成的公开状态才能进入 continuation 构造。
- continuation 携带 `visible`、`flags`、`marks`、`state`、`trace` 和 `traceFacts` 的一致检查点。
- 继续构造不得使用真实雷图推断未公开结论。
- 普通50×50可在不降低难度阈值的前提下增加后续共享推理层。

## 非目标与反模式

- 不从 `map/bombs` 直接推导认证 `state`。
- 不把局部 `view` 当成完整求解器状态。
- 不放宽 `openingMinimum`、`fits`、无猜或问号验收条件。
- 不复制棋盘、不分区拼接、不按零格比例筛选。

## 方案

### A：认证后再生长

首岛先物化为完整棋盘，由 `verify` 生成正式 trace/checkpoint；随后在检查点公开边界上继续构造并再次认证。

### B：让 finishGrowth 直接产出认证状态

不采用。它会把局部雷图补全和认证状态混在一起，容易误把真实雷位当公开推论，且扩大生成层与认证层耦合。

### C：统一 checkpoint 转换器

采用。新增生成层可调用的转换入口，唯一来源是 `verify(..., trace:true, traceFacts:true, observeRound)`；转换器只复制公开状态，不读取或推断隐藏雷位。

## 接口设计

```js
verifiedCheckpoint(board, params, options = {})
// -> { visible, flags, marks, state, trace, traceFacts, round, end }
```

- `visible`：检查点的公开数字数组副本。
- `flags`：检查点已展示的旗帜集合副本。
- `marks`：认证器内部已确认雷集合副本；不包含未公开雷位。
- `state`：认证器 `observeRound` 提供的 `safe/mine/either` 状态副本。
- `trace`、`traceFacts`：从开局到检查点的正式证明前缀。
- `round/end`：对应 round 元数据与 trace 结束位置。

## 状态流

```text
首岛完整雷图
  -> verify(certify + trace + traceFacts + observeRound)
  -> verifiedCheckpoint
  -> construct(continuation=checkpoint)
  -> verify(certify + trace)
  -> session.certify / fits
```

如果首岛没有通过正式认证，或没有可用 checkpoint，必须回退现有 simple 补全路径；不得猜测性生成 continuation。

## 验收

1. 既有问号、外扩、最少证明、调度回归保持通过。
2. checkpoint 的 `visible/state/marks` 与同一次 verify 的 observeRound 精确一致。
3. 删除或篡改 checkpoint 中任何未公开雷位不会被转换器检测为可用结论；转换器不读取它们。
4. 普通50×50性能和难度实测：平均线索、多线索密度、峰值不得低于当前候选；成功时必须通过完整 `session.certify`。
5. 失败或预算不足时保留原候选，不将 `minimum-unavailable` 当作必须猜。
