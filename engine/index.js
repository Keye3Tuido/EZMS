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
  const {adj,candidate,opening,reveal,numberAction}=board;
  const {equivalentGroups,classify,transfer,possibleMineTotals,selectionTotals,gate}=model;
  const {analyze,minimumProof,enumerateNoGuess,confirmationTargets,advance,verify,verifyPlayable,hint,playableHint,shortestHint,inspect,expand,publicBoard,materialize,hideClues,prepareQuestions}=inference;
  const {growClues,sharedOpening,constrainedDualSharedOpening,jointWitnessOpening,dualSharedOpening,dualSharedGeometry,publicAnchorExtension,difficultyDefaults,generationRanking,generationSchedule,generate,polishCandidate}=generation;
  return {version:22,adj,candidate,opening,reveal,numberAction,analyze,equivalentGroups,minimumProof,classify,transfer,
    enumerateNoGuess,growClues,sharedOpening,constrainedDualSharedOpening,jointWitnessOpening,dualSharedOpening,dualSharedGeometry,publicAnchorExtension,possibleMineTotals,selectionTotals,confirmationTargets,gate,advance,verify,verifyPlayable,hint,playableHint,shortestHint,inspect,expand,
    publicBoard,materialize,hideClues,prepareQuestions,difficultyDefaults,generationRanking,generationSchedule,generate,polishCandidate,
    assessDifficulty:difficulty.assess,levelExponent:difficulty.levelExponent,levelLayer:difficulty.levelLayer,
    structureScore:difficulty.structureScore,levelContent:difficulty.levelContent,difficultyLevels:difficulty.levels};
}

function minesEngineWorkerSource() {
  // 直接打开 index.html 时，Blob Worker 也能获得与页面相同的模块。
  return [makeMinesBoard,makeSelectionTotals,makeConstraintRows,makeConstraintTransfer,makeConstraintTree,makeConstraintComponents,makeConstraintSearch,makeMinesConstraints,makeMinesShortestProof,makeProofTechniques,
    makeInferenceCertificate,makeInferenceAnalysis,makeInferencePieces,makeInferenceMinimum,makeInferenceHint,makeInferenceVerify,makeInferencePlayable,makeInferenceHiding,makeMinesInference,
    makeClueGrowth,makeCompactCancellation,makeMinesDifficulty,makeCoreLibrary,
    makeGenerationTopology,makeGenerationGrowth,makeGenerationRoundQuality,makeGenerationConstruct,makeGenerationIslands,makeGenerationSeams,makeGenerationDense,makeGenerationSplice,makeGenerationContinuation,makeGenerationRanking,makeGenerationSession,makeGenerationSearch,makeMinesGeneration,makeMinesEngine].map(factory=>factory.toString()).join('\n')+
    `\nconst junctionTable=${JSON.stringify(typeof junctionTable!=='undefined'?junctionTable:[])};`+
    `\nconst coreBlocks=${JSON.stringify(typeof coreBlocks!=='undefined'?coreBlocks:[])};`;
}

if(typeof module!=='undefined') module.exports=makeMinesEngine({
  board:require('./board'),constraints:require('./constraints'),inference:require('./inference'),shortest:require('./shortest-proof'),generation:require('./generation'),
  difficulty:require('./difficulty')
});
