'use strict';

// 推理层的组装入口。各部分按依赖顺序创建，后面的部分只使用前面部分与底层模块提供的能力：
// 证书推导 → 推导分析 → 群岛子局面 → 最少线索 → 提示 → 回放验证 → 对局接口。
function makeMinesInference(board,model,shortest,makeTechniques=makeProofTechniques,parts) {
  const {certificate=makeInferenceCertificate,analysis=makeInferenceAnalysis,pieces=makeInferencePieces,minimum=makeInferenceMinimum,hint=makeInferenceHint,
    verify=makeInferenceVerify,playable=makeInferencePlayable,hiding=makeInferenceHiding,difficulty=makeMinesDifficulty}=parts??{};
  const {range,random,split,equivalentGroups}={...board,...model};
  const deps={...board,...model,...makeTechniques({range,random,split,equivalentGroups}),shortest,...difficulty()};
  for(const make of [certificate,analysis,pieces,minimum,hint,verify,playable,hiding]) Object.assign(deps,make(deps));
  const {analyze,minimumProof,enumerateNoGuess,confirmationTargets,advance,verify:verifyBoard,verifyPlayable,hint:hintMove,
    playableHint,shortestHint,inspect,expand,publicBoard,materialize,hideClues,prepareQuestions,exchangeQuestions,elementary,overlapProof,minimizeMove,openingProof,batchMove,
    summarizeSupports,compareDifficulty,certificateProof,certificateLayer,weightLayer}=deps;
  return {analyze,minimumProof,enumerateNoGuess,confirmationTargets,advance,verify:verifyBoard,verifyPlayable,hint:hintMove,
    playableHint,shortestHint,inspect,expand,publicBoard,materialize,hideClues,prepareQuestions,exchangeQuestions,
    elementary,overlapProof,minimizeMove,openingProof,batchMove,summarizeSupports,compareDifficulty,certificateProof,certificateLayer,weightLayer};
}

if(typeof module!=='undefined') module.exports=(board,model,shortest)=>makeMinesInference(board,model,shortest,require('./proof-techniques'),{
  certificate:require('./inference/certificate'),analysis:require('./inference/analysis'),pieces:require('./inference/pieces'),minimum:require('./inference/minimum'),hint:require('./inference/hint'),
  verify:require('./inference/verify'),playable:require('./inference/playable'),hiding:require('./inference/hiding'),difficulty:require('./difficulty')});
