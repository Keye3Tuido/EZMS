'use strict';

// 并行搜索接收 Worker 适配器和引擎策略，通过事件通知页面。
function makeGenerationController({rank,scheduleFor,logicalCores,randomSeed,openWorker,workerCode=generationWorkerCode,
  onChange,onStart,onCandidate,onProgress,onFailure,onResult}) {
  let activeSearch, closestCandidate;

  function discardCandidate() {
    const hadCandidate=!!closestCandidate;
    closestCandidate=undefined;
    return hadCandidate;
  }

  function stop(keepCandidate=false) {
    for(const lane of activeSearch?.active??[]) lane.terminate();
    activeSearch=null;
    if(!keepCandidate) discardCandidate();
    onChange();
  }

  function start(p) {
    // 普通档与网络档的会话目标线索数：每次生成在线索带上随机取一个，所有线程共用。
    // 候选按与目标的距离比较，开局规模随会话散开；同一随机输入仍得到同一棋局。
    // 网络档取构造带面积的 5%～11%。普通档不整体降难度：上限取实测可达的面积的 7.5%（至少 7），
    // 目标最多比上限低一条线索。
    if(p.level==='normal' || p.level==='network') {
      const area=p.w*p.h, network=p.level==='network';
      const hi=network ? Math.max(3,Math.round(area*.11)) : Math.max(7,Math.round(area*.075));
      const lo=network ? Math.max(3,Math.round(area*.05)) : Math.max(5,hi-1);
      const peak=lo+Math.floor(randomSeed()/4294967296*(hi-lo+1));
      p={...p,variant:{peak}};
    }
    const {target,compareCandidates}=rank(p);
    const schedule=scheduleFor(p,logicalCores());
    closestCandidate=undefined;
    let canStartMore=true, originalLane, replacedOriginal=false;
    const task=activeSearch={lanes:new Map(),active:new Set()};
    function progress() {
      let tried=0,passed=0;
      for(const lane of task.lanes.values()) {tried+=lane.tried;passed+=lane.passed;}
      const report=closestCandidate?.report;
      const closest=report&&{average:report.averageClues,multiPercent:report.advancedDensity*100,peak:report.clues};
      return {tried,passed,closest,target};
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
      onFailure(kind,detail,closestCandidate);
    }
    function startLane(originalTarget) {
      const seed=randomSeed();
      const lane=openWorker(workerCode);
      lane.onmessage=({data})=>{
        if(activeSearch!==task || !task.active.has(lane)) return;
        if(data.error) {failed(lane,'search',data.error);return;}
        if(data.question) {
          const candidate=data.question;
          if(!candidate?.board) return;
          if(!closestCandidate || compareCandidates(candidate,closestCandidate)<=0) {
            closestCandidate={...candidate,p};
            onCandidate();
          }
          if(data.final) {
            const {tried}=progress();
            task.lanes.set(lane,{...task.lanes.get(lane),tried:Math.max(task.lanes.get(lane)?.tried??0,tried)});
            stop();
            onResult(candidate,p,tried);
          }
          return;
        }
        if(data.progress) {
          task.lanes.set(lane,data.progress);
          if(data.candidate && (!closestCandidate || compareCandidates(data.candidate,closestCandidate)<0)) {
            closestCandidate={...data.candidate,p};
            onCandidate();
          }
          const merged=progress();
          if(closestCandidate) closestCandidate.progress=merged;
          startLanes(schedule.lanesAt(merged.tried));
          onProgress(merged,closestCandidate?.report);
          return;
        }
        const result=data.result;
        if(schedule.continuous) {
          // 持续搜索：达标局作为候选参与比较，该线程换新种子继续，直到玩家开局。
          const finished=task.lanes.get(lane)??{tried:0,passed:0};
          task.lanes.set(lane,{tried:Math.max(finished.tried,result.tried??0),passed:Math.max(finished.passed,result.passed??0)});
          task.active.delete(lane);
          lane.terminate();
          if(!closestCandidate || compareCandidates(result,closestCandidate)<0) {
            closestCandidate={...result,p};
            onCandidate();
          }
          const merged=progress();
          closestCandidate.progress=merged;
          try { startLane(lane===originalLane); }
          catch { /* 其余线程继续搜索。 */ }
          onProgress(merged,closestCandidate.report);
          if(!task.active.size) {stop(true);onFailure('worker',undefined,closestCandidate);}
          return;
        }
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
      // 退役线程仍计入累计进度，补位只占原有的一个并发名额。持续搜索按正在运行的线程计数。
      const scheduled=schedule.continuous ? task.active.size : task.lanes.size-Number(replacedOriginal);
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

  return {start,stop,discardCandidate,
    get searching(){return !!activeSearch;},
    get candidate(){return closestCandidate;}
  };
}

if(typeof module!=='undefined') module.exports=options=>makeGenerationController({...options,workerCode:options.workerCode??require('./search-worker')});
