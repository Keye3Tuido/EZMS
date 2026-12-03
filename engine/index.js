// 组装应用与 Worker 共享的引擎接口。各模块通过传入的能力协作。
function makeMinesEngine(factories) {
  'use strict';
  const {board:makeBoard=makeMinesBoard,constraints:makeConstraints=makeMinesConstraints,
    inference:makeInference=makeMinesInference,
    shortest:makeShortest=makeMinesShortestProof, generation:makeGeneration=makeMinesGeneration,
    difficulty:makeDifficulty=makeMinesDifficulty}=factories??{};
  const board=makeBoard();
  const model=makeConstraints(board);
  const inference=makeInference(board,model,makeShortest(model));
  const generation=makeGeneration(board,model,inference);
  const difficulty=makeDifficulty();
  // 困难档的汇总指数由种子抽取，同一次搜索的全部线程共用。
  const hardExponent=seed=>{const r=board.random(seed);return difficulty.sampleQ(()=>r(1<<30)/(1<<30));};
  const {adj,candidate,opening,reveal,numberAction}=board;
  const {equivalentGroups,classify,transfer,possibleMineTotals,selectionTotals,gate}=model;
  const {analyze,minimumProof,enumerateNoGuess,confirmationTargets,advance,verify,verifyPlayable,hint,playableHint,shortestHint,inspect,expand,publicBoard,materialize}=inference;
  const {growClues,difficultyDefaults,generationRanking,generationSchedule,generate}=generation;
  return {version:22,adj,candidate,opening,reveal,numberAction,analyze,equivalentGroups,minimumProof,classify,transfer,
    enumerateNoGuess,growClues,possibleMineTotals,selectionTotals,confirmationTargets,gate,advance,verify,verifyPlayable,hint,playableHint,shortestHint,inspect,expand,
    publicBoard,materialize,difficultyDefaults,generationRanking,generationSchedule,generate,
    assessDifficulty:difficulty.assess,levelExponent:difficulty.levelExponent,hardExponent};
}

function minesEngineWorkerSource() {
  // 直接打开 index.html 时，Blob Worker 也能获得与页面相同的模块。
  return [makeMinesBoard,makeSelectionTotals,makeConstraintRows,makeConstraintTransfer,makeConstraintSearch,makeMinesConstraints,makeMinesShortestProof,makeProofTechniques,
    makeInferenceCertificate,makeInferenceAnalysis,makeInferenceMinimum,makeInferenceHint,makeInferenceVerify,makeInferencePlayable,makeMinesInference,
    makeClueGrowth,makeCompactCancellation,makeMinesDifficulty,
    makeGenerationTopology,makeGenerationGrowth,makeGenerationConstruct,makeGenerationSeams,makeGenerationDense,makeGenerationContinuation,makeGenerationRanking,makeGenerationSession,makeGenerationSearch,makeMinesGeneration,makeMinesEngine].map(factory=>factory.toString()).join('\n');
}

if(typeof module!=='undefined') module.exports=makeMinesEngine({
  board:require('./board'),constraints:require('./constraints'),inference:require('./inference'),shortest:require('./shortest-proof'),generation:require('./generation'),
  difficulty:require('./difficulty')
});
