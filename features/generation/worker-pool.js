'use strict';

// 并行搜索接收 Worker 适配器和引擎策略，通过事件通知页面。
function makeGenerationController({rank,scheduleFor,logicalCores,randomSeed,openWorker,workerCode=generationWorkerCode,
  onChange,onStart,onProgress,onFailure,onResult}) {
  let activeSearch;

  function stop() {
    for(const lane of activeSearch?.active??[]) lane.terminate();
    activeSearch=null;
    onChange();
  }

  function start(p) {
    const {target}=rank(p);
    const schedule=scheduleFor(p,logicalCores());
    let canStartMore=true, originalLane, replacedOriginal=false;
    const task=activeSearch={lanes:new Map(),active:new Set()};
    function progress() {
      let tried=0,passed=0;
      for(const lane of task.lanes.values()) {tried+=lane.tried;passed+=lane.passed;}
      return {tried,passed,target};
    }
    function failed(lane,kind,detail) {
      if(activeSearch!==task || !task.active.delete(lane)) return;
      lane.terminate();
      if(lane===originalLane) {
        if(!replacedOriginal) {
          try { startLane(true); replacedOriginal=true; return; }
          catch { /* 已运行的辅助线程仍可完成搜索。 */ }
        }
      }
      if(task.active.size) return;
      stop(true);
      onFailure(kind,detail);
    }
    function startLane(originalTarget) {
      const seed=randomSeed();
      const lane=openWorker(workerCode);
      lane.onmessage=({data})=>{
        if(activeSearch!==task || !task.active.has(lane)) return;
        if(data.error) {failed(lane,'search',data.error);return;}
        if(data.question) {
          // 首个成功棋局（删问号后）即为结果，其余线程终止。
          if(!data.final || !data.question.board) return;
          const {tried}=progress();
          stop();
          onResult(data.question,p,tried);
          return;
        }
        if(data.progress) {
          task.lanes.set(lane,data.progress);
          const merged=progress();
          startLanes(schedule.lanesAt(merged.tried));
          onProgress(merged);
          return;
        }
        const result=data.result;
        task.lanes.set(lane,result);
        task.finalResult={lane,result};
        // 等待 Worker 完成最终问号准备；question(final) 到达后再终止并开局。
        return;
      };
      lane.onerror=()=>failed(lane,'worker');
      try { lane.postMessage({p,seed,originalTarget}); }
      catch(error) { lane.terminate(); throw error; }
      task.lanes.set(lane,{tried:0,passed:0});
      task.active.add(lane);
      if(originalTarget) originalLane=lane;
    }
    function startLanes(desired) {
      // 退役线程仍计入累计进度，补位只占原有的一个并发名额。
      const scheduled=task.lanes.size-Number(replacedOriginal);
      for(let count=scheduled;canStartMore && count<desired;count++) {
        try { startLane(!originalLane); }
        catch { canStartMore=false; }
      }
    }
    startLanes(schedule.initial);
    if(!task.active.size) {
      stop();
      onFailure('startup');
      return;
    }
    onChange();
    onStart();
  }

  return {start,stop,
    get searching(){return !!activeSearch;}
  };
}

if(typeof module!=='undefined') module.exports=options=>makeGenerationController({...options,workerCode:options.workerCode??require('./search-worker')});
