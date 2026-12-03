'use strict';

// 生成层的组装入口。各部分按依赖顺序创建，后面的部分只使用前面部分与底层模块提供的能力：
// 共有拓扑 → 开局生长 → 布雷构造 → 接缝与密排 → 密排搜索 → 续局 → 难度排序 → 搜索会话 → 持续搜索。
function makeMinesGeneration(board,model,inference,makeGrowth=makeClueGrowth,makeCompact=makeCompactCancellation,parts,
  makeDifficulty=makeMinesDifficulty) {
  const {topology=makeGenerationTopology,growth=makeGenerationGrowth,construct=makeGenerationConstruct,seams=makeGenerationSeams,
    dense=makeGenerationDense,continuation=makeGenerationContinuation,ranking=makeGenerationRanking,
    session=makeGenerationSession,search=makeGenerationSearch}=parts??{};
  const deps={...board,...model,...inference,...makeGrowth(board),compactCancellation:makeCompact(board,model,inference),
    ...makeDifficulty()};
  for(const make of [topology,growth,construct,seams,dense,continuation,ranking,session,search]) Object.assign(deps,make(deps));
  const {growClues,difficultyDefaults,generationRanking,generationSchedule,generate,topologyOf,topologyTrials,reduceTopology,sharedSeamTotals}=deps;
  return {growClues,difficultyDefaults,generationRanking,generationSchedule,generate,topologyOf,topologyTrials,reduceTopology,sharedSeamTotals};
}

if(typeof module!=='undefined') module.exports=(board,model,inference)=>makeMinesGeneration(board,model,inference,
  require('./clue-growth'),require('./compact-generation'),{
    topology:require('./generation/topology'),growth:require('./generation/growth'),construct:require('./generation/construct'),
    seams:require('./generation/seams'),dense:require('./generation/dense'),continuation:require('./generation/continuation'),
    ranking:require('./generation/ranking'),session:require('./generation/session'),search:require('./generation/search')},
    require('./difficulty'));
