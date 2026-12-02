'use strict';

const makeProofSelectionExpression=typeof module==='undefined'?makeSelectionExpression:require('../selection/expression');

// 推导公式渲染的组装入口。公式基元 → 最短推导步骤（内部再分合并方程、已证事实、区域作差、结论推导、证书链）→ 批量推导步骤。
function makeProofRenderer(options,parts) {
  const {primitives=makeFormulaPrimitives,shortest=makeShortestSteps,batch=makeBatchSteps,shortestParts}=parts??{};
  const deps={...options,makeCompactor:makeProofSelectionExpression().makeCompactor};
  Object.assign(deps,primitives(deps));
  Object.assign(deps,shortest(deps,shortestParts));
  Object.assign(deps,batch(deps));
  const {steps,prepareShortestSteps,chip,regionChips,proofPreview}=deps;
  return {steps,prepareShortestSteps,chip,regionChips,proofPreview};
}

if(typeof module!=='undefined') module.exports=options=>makeProofRenderer(options,{
  primitives:require('./formula/primitives'),shortest:require('./formula/shortest-steps'),batch:require('./formula/batch-steps'),
  shortestParts:{equations:require('./formula/equations'),facts:require('./formula/facts'),differences:require('./formula/differences'),
    conclusions:require('./formula/conclusions'),chains:require('./formula/chains')}});
