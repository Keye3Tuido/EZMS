'use strict';

// 生成层的组装入口。各部分按依赖顺序创建，后面的部分只使用前面部分与底层模块提供的能力：
// 共有拓扑 → 开局生长 → 布雷构造 → 群岛补全 → 接缝与密排 → 密排搜索 → 层次零件 → 续局 → 难度排序 → 搜索会话 → 持续搜索。
function makeMinesGeneration(board,model,inference,makeGrowth=makeClueGrowth,makeCompact=makeCompactCancellation,parts,
  makeDifficulty=makeMinesDifficulty,table=typeof junctionTable!=='undefined'?junctionTable:[],
  cores=typeof coreBlocks!=='undefined'?coreBlocks:[],makeCores=typeof makeCoreLibrary!=='undefined'?makeCoreLibrary:undefined) {
  const {topology=makeGenerationTopology,growth=makeGenerationGrowth,roundQuality=makeGenerationRoundQuality,construct=makeGenerationConstruct,islands=makeGenerationIslands,seams=makeGenerationSeams,
    dense=makeGenerationDense,splice=makeGenerationSplice,continuation=makeGenerationContinuation,ranking=makeGenerationRanking,
    session=makeGenerationSession,search=makeGenerationSearch}=parts??{};
  const deps={...board,...model,...inference,...makeGrowth(board),compactCancellation:makeCompact(board,model,inference),junctionTable:table,coreLibrary:makeCores?.(cores),
    ...makeDifficulty()};
  for(const make of [topology,growth,roundQuality,construct,islands,seams,dense,splice,continuation,ranking,session,search]) Object.assign(deps,make(deps));
  const {growClues,sharedOpening,constrainedDualSharedOpening,jointWitnessOpening,dualSharedOpening,dualSharedGeometry,publicAnchorExtension,difficultyDefaults,generationRanking,generationSchedule,generate,polishCandidate,topologyOf,topologyTrials,reduceTopology,sharedSeamTotals}=deps;
  return {polishCandidate,growClues,sharedOpening,constrainedDualSharedOpening,jointWitnessOpening,dualSharedOpening,dualSharedGeometry,publicAnchorExtension,difficultyDefaults,generationRanking,generationSchedule,generate,topologyOf,topologyTrials,reduceTopology,sharedSeamTotals};
}

if(typeof module!=='undefined') module.exports=(board,model,inference)=>makeMinesGeneration(board,model,inference,
  require('./clue-growth'),require('./compact-generation'),{
    topology:require('./generation/topology'),growth:require('./generation/growth'),roundQuality:require('./generation/round-quality'),construct:require('./generation/construct'),islands:require('./generation/islands'),
    seams:require('./generation/seams'),dense:require('./generation/dense'),splice:require('./generation/splice'),continuation:require('./generation/continuation'),
    ranking:require('./generation/ranking'),session:require('./generation/session'),search:require('./generation/search')},
    require('./difficulty'),require('./junction-table'),[...require('./cores/blocks'),...require('./cores/shards')],require('./cores/library'));
