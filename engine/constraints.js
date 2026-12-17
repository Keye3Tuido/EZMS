'use strict';

// 约束层的组装入口。各部分按依赖顺序创建：约束行 → 区域传递 → 合并树传递 → 分量分类 → 精确分类；选区总雷数建立在约束行之上。
function makeMinesConstraints(board,makeTotals=makeSelectionTotals,parts) {
  const {rows=makeConstraintRows,transfer=makeConstraintTransfer,tree=makeConstraintTree,components=makeConstraintComponents,search=makeConstraintSearch}=parts??{};
  const deps={...board};
  for(const make of [rows,transfer,tree,components,search]) Object.assign(deps,make(deps));
  const {adj,split,equivalentGroups,constraints,classify,transfer:transferBoard,transferRows,transferCounts,classifyRows,possibleMineTotals,gate}=deps;
  const {selectionTotals}=makeTotals({adj,constraints,split});
  return {split,equivalentGroups,constraints,classify,transfer:transferBoard,transferRows,transferCounts,classifyRows,possibleMineTotals,selectionTotals,gate};
}

if(typeof module!=='undefined') module.exports=(board)=>makeMinesConstraints(board,require('./selection-totals'),{
  rows:require('./constraints/rows'),transfer:require('./constraints/transfer'),tree:require('./constraints/tree'),components:require('./constraints/components'),search:require('./constraints/search')});
