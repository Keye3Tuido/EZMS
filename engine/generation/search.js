'use strict';

// 持续搜索：按轮次尝试各条构造路径，交给搜索会话认证，直到找到达标棋局。
function makeGenerationSearch(deps) {
  const {adj,islandCompletions,tiledCompletions,beginGrowth,growClues,branchedOpenings,candidate,compactCancellation,compactOverlap,compareGrowthOptions,construct,countSharedIntersections,denseOpeningSearch,difficultyDefaults,finishGrowth,generationRanking,growLayout,growTopologyLayout,growWithin,growthOptions,growthSafeCells,nearbyClues,opening,projectDenseOpening,pruneTopology,random,rectangularCompletions,reduceTopology,refine,seamPlacements,seedCompact,seedLargeOpening,seedOpening,shapedCompletions,spliceParts,weightedParts,standardDifficulty,startSession,topologyOf,topologyTrials,topologyVariants,usesLargeTopology,verify}=deps;

  function* generate(p,seed,onCandidate,options={}) {
    const {originalTarget=false}=options;
    const {target,fits,compare,compareClosest,compareCandidates,primary,atLeast:rankAtLeast}=generationRanking(p);
    const area=p.w*p.h, tiny=area===2 || p.w===2 && p.h===2;
    const required=Math.max(target.peak,Math.ceil(target.average),target.multiPercent>0?3:1);
    const maxClues=p.mines===0?1:area-(p.mines??1);
    if(area===1 || required>maxClues || tiny && (required>1 || p.mines>0))
      throw Error('该尺寸和难度下限无法构造需要推理的棋局。请调低难度或增大棋盘。');
    const ns=adj(p.w,p.h), r=random(seed);
    if(tiny) {
      const board=candidate({...p,mines:0},seed,ns);
      board.opening=[board.first];
      board.fixedLayout=true;
      const report=verify(board,{...p,mines:0},{certify:true});
      if(report.status!=='passed') throw Error('未能验证最小棋盘的开局。');
      yield {board,report,target,tried:1,passed:1,constructed:1,route:'compact'};
      return;
    }
    let near;
    const compact=ns.length<=64 || Math.min(p.w,p.h)<5;
    const multi=target.multiPercent/100;
    const standard=standardDifficulty(p.w,p.h);
    const hard=target.average>standard.minAverage || target.multiPercent>standard.minMultiPercent || target.peak>standard.minPeakClues ?
      {multi:4*multi,peak:target.peak>standard.minPeakClues?.75:0} : null;
    const min=Math.max(1,Math.ceil(ns.length*.16)), max=Math.max(min,Math.floor(ns.length*.28));
    const densePeak=(Math.floor(p.w/2)+1)*Math.floor(p.h/2);
    // 只有密排档走密排构造（docs/difficulty-model.md §8）：边长 6～10 的棋盘用密排搜索，更大的棋盘用
    // junctionPeak 路径里的密排开局。其余各档不走密排：密排的 ±1 大交替和会压过本档的结构。
    const denseLevel=p.level==='dense' && Math.min(p.w,p.h)>=6 && Math.max(p.w,p.h)<=10;
    const searchDense=(p.w===10 && p.h===10 && (!p.level || p.level==='normal') || denseLevel) && target.peak>=18;
    const denseSearch=searchDense ? denseOpeningSearch(p,ns,near??=nearbyClues(ns),seed^0x53ce,densePeak,target.peak,target.multiPercent) : null;
    const denseVariations=searchDense ? denseOpeningSearch(p,ns,near,seed^0xd8f1,densePeak,target.peak,target.multiPercent,false) : null;
    const compactSearch=p.w===5 && p.h===5 && target.peak>=10 ? compactCancellation(p,ns,seed,growWithin,near??=nearbyClues(ns),
      (givens,id)=>topologyVariants(ns,givens,id,target.multiPercent)) : null;
    const randomTrials=Math.max(0,4-Math.max(target.peak,Math.ceil(target.average*2),2+Math.ceil(target.multiPercent/4)));
    const linkRounds=target.peak>=10 && (target.multiPercent>0 || target.average>1);
    const defaults=difficultyDefaults();
    const minSide=Math.min(p.w,p.h);
    const denseDefault=minSide>=16 && p.mines==null && target.average===defaults.minAverage &&
      target.multiPercent===defaults.minMultiPercent && target.peak===defaults.minPeakClues;
    const growLarge=Math.min(p.w,p.h)>=8 && target.peak>=10 && !searchDense;
    const junctionPeak=growLarge && target.peak>densePeak;
    const largeTopology=usesLargeTopology(p,target.peak);
    // junctionPeak 路径：用 ⌊area×0.185⌋ 替代 densePeak 作为首轮规模上限，
    // 直接从实际可行范围出发，避免在 preserveCancellation 必然失败的高密度规模上浪费轮次。
    // 11×11: densePeak=30→22；12×12: densePeak=42→26；16×16: min(36,47)=36（不变）。
    const firstPeak=junctionPeak&&!largeTopology?Math.min(36,Math.floor(ns.length*.185),target.peak):Math.min(36,densePeak,target.peak);
    const topologyStart=Math.min(56,densePeak,target.peak);
    const widerTopologyStart=Math.min(64,densePeak,target.peak);
    let downsizing=0, topologyDownsizing=2, widerTopologyDownsizing=2;
    const session=startSession({p,seed,onCandidate,ranking:{target,fits,compareClosest,compareCandidates,primary,atLeast:rankAtLeast},multi,linkRounds,denseDefault});
    const {duplicate,certify,progress,improveLaterRounds,improveSeamRounds,atLeast}=session;
    if(tiledCompletions && minSide>30 && p.mines==null && target.peak<=9 && (!p.level || p.level==='normal')) {
      // 结构组合不达标就继续搜索，不回退角落堆雷制造大片空白。
      for(let k=1;;k++) {
        for(const board of tiledCompletions(p,(seed^Math.imul(k-1,0x9e3779b9))>>>0)) {
          session.constructed++;
          const report=certify(board,k);
          if(report?.status==='passed' && report.openingMinimum && report.steps && fits(report)) {
            yield {board,report,target,tried:k,passed:session.passed,constructed:session.constructed,route:'question-seams'};
            return;
          }
        }
        yield progress(k);
      }
    }
    for(let k=1;;k++) {
      session.openingMemos=area>=100?new Map():undefined;
      const id=r(4294967296), natural=min+r(max-min+1);
      const freeSeed=randomTrials ? random(id^0x4c15) : null;
      for(let i=0;i<randomTrials;i++) {
        const board=candidate({...p,mines:p.mines??natural,start:'random',safe:'zero'},freeSeed(4294967296),ns);
        if(!board) continue;
        board.opening=[board.first];
        if(duplicate(board)) continue;
        session.constructed++;
        const report=certify(board,k);
        if(report.status==='passed' && report.steps && fits(report)) {
          yield {board,report,target,tried:k,passed:session.passed,constructed:session.constructed,route:'random'};
          return;
        }
      }
      if(compactSearch) for(let i=0;i<512;i++) for(const board of compactSearch()) {
        if(duplicate(board)) continue;
        session.constructed++;
        const report=certify(board,k);
        if(report.status==='passed' && report.steps && fits(report)) {
          yield {board,report,target,tried:k,passed:session.passed,constructed:session.constructed,route:'compact-cancellation'};
          return;
        }
      }
      const improved=improveLaterRounds(k);
      if(improved) {yield improved;return;}
      if(denseSearch && (session.closest?.report.clues??0)<=densePeak) {
        function* candidates() {
          yield* denseSearch();
          if(k%4===0) yield* denseVariations();
        }
        for(const {board} of candidates()) {
          if(duplicate(board)) continue;
          session.constructed++;
          const report=certify(board,k);
          if(report.status==='passed' && report.steps && fits(report)) {
            yield {board,report,target,tried:k,passed:session.passed,constructed:session.constructed,route:'dense-transfer'};
            return;
          }
        }
        // 密排直接搜索目标档时，每四轮交替一次通用构造。
        if(target.peak<=densePeak && k%4!==0 && (session.closest?.report.clues??0)<target.peak) {
          yield progress(k);
          continue;
        }
      }
      const profile=((seed>>>0)+k-1)%4;
      const dense=random(id^0xd3ab);
      const denseRound=hard && k%4!==0 && k%3!==0;
      const density=target.peak>=6 ? .34+dense(41)/100 : .23+dense(26)/100;
      const sampledMines=denseRound?Math.round(ns.length*density):natural;
      // 紧凑生长与通用生长各自保留搜索轮次。
      const largeRound=(k-1)%8;
      const denseDefaultRound=denseDefault && largeRound!==(originalTarget?6:7);
      const mines=p.mines??(denseDefault ? Math.round(area*(.16+dense(k%4===0?16:8)/100)) : sampledMines);
      const directed=hard && k%4!==0 ? hard : null;
      const refineShaped=!linkRounds && directed && (target.average>1 || target.multiPercent>0);
      let shapedCandidate, shapedGrowthBudget=8, branchedBudget=5;
      function evaluateRefinement(refined,requiredGivens) {
        session.constructed++;
        if(!duplicate(refined)) return certify(refined,k,true,requiredGivens);
      }
      function evaluateShaped(start,mineCount,limit,sharedDraw,edgeFloor=0) {
        const requiredGivens=start.route?start.givens:undefined;
        const route=start.route??'connected-transfer';
        function* completions() {
          // 大棋盘先试群岛：零格少，各岛可分别认证。
          // 岛只有 6～9 条线索，峰值目标更高时不用群岛。
          const outward=(!hard || target.peak<=9) && construct(p,id,ns,mineCount,start,undefined,null,{simple:true});
          if(outward) yield outward;
          if(target.peak<=9) yield* islandCompletions(p,ns,mineCount,start,id);
          if(start.dense && (!denseDefault || k%2) && Math.min(p.w,p.h)>=16) yield* rectangularCompletions(p,ns,mineCount,start,id);
          yield* shapedCompletions(p,ns,mineCount,start,id,limit);
        }
        const growable=sharedDraw && shapedGrowthBudget ? growthSafeCells(start) : [];
        const branches=branchedBudget && denseDefaultRound && minSide<32 && start.dense
          ? branchedOpenings(ns,p.w,start,id,edgeFloor).slice(0,2).sort((a,b)=>b.extraEdges-a.extraEdges) : [];
        for(const board of completions()) {
          // 新增数字已由局部雷图保证安全，交给整局推导认证。
          // 分支与续长都基于原开局，群岛棋盘跳过。
          for(const branch of board.islands?[]:branches) {
            if(!branchedBudget) break;
            const extended={...board,opening:branch.givens};
            if(duplicate(extended)) continue;
            branchedBudget--;
            session.constructed++;
            const report=certify(extended,k);
            if(report.status==='passed' && report.openingMinimum && report.steps && fits(report)) {
              return {board:extended,report,target,tried:k,passed:session.passed,constructed:session.constructed,route};
            }
          }
          if(shapedGrowthBudget && growable.length && !board.islands) {
            // 试探已有数字和共享区能否继续扩张，再进入常规认证路径。
            const baseSize=board.opening.length;
            const first=growthOptions(ns,growable,board,baseSize,sharedDraw,edgeFloor);
            const extensions=[];
            for(const option of first.slice(0,4)) {
              const next=growthOptions(ns,growable,option.board,baseSize,sharedDraw,edgeFloor);
              extensions.push(...next.slice(0,2),option);
            }
            extensions.sort((a,b)=>b.regions-a.regions || compareGrowthOptions(a,b));
            for(const {board:extended} of extensions) {
              if(!shapedGrowthBudget) break;
              if(duplicate(extended)) continue;
              shapedGrowthBudget--;
              session.constructed++;
              const report=certify(extended,k);
              if(report.status==='passed' && report.steps && fits(report)) {
                return {board:extended,report,target,tried:k,passed:session.passed,constructed:session.constructed,route};
              }
            }
          }
          if(duplicate(board)) continue;
          session.constructed++;
          const report=certify(board,k,!!refineShaped,requiredGivens);
          if(report?.status!=='passed' || !report.steps) continue;
          if(fits(report)) return {board,report:{...report,trace:[]},target,tried:k,passed:session.passed,constructed:session.constructed,route};
          if(refineShaped && report.clues>=target.peak &&
            (!shapedCandidate || compareClosest(report,shapedCandidate.report)<0)) {
            shapedCandidate={board,report,start,route,requiredGivens};
          }
        }
      }
      // 网络档：纯二部随机生长（不开三线索交汇），线索数取面积的 5%～11%，补全后认证。
      if(p.level==='network') for(let attempt=0;attempt<4;attempt++) {
        const shapeId=id^Math.imul(attempt+1,0x2b1d);
        const count=Math.max(3,Math.round(area*(.05+dense(7)/100)));
        const growth=beginGrowth(ns);
        const shape=growClues(p,ns,count,shapeId,0,{onPlace:growth.add});
        if(!shape) continue;
        const [start]=finishGrowth(p,ns,shapeId,p.mines??Math.round(area*(.18+dense(9)/100)),{...growth,route:shape.route});
        if(!start) continue;
        const networkResult=evaluateShaped(start,start.mines,2,undefined,0);
        if(networkResult) {yield networkResult;return;}
      }
      // 数推档定向构造整数推导零件（docs/difficulty-model.md §8）：零件之间不共有格，按封闭取值布雷，
      // 零件内的被钉死区域在其余区域已知时仍只能由整数推导得出。自由格雷密度 20%。
      // 权解档放置实测的加权线性零件（splice.js 的 weightedParts，核心取自核心库），同一条路径补全与认证。
      if(p.level==='integer' || p.level==='weighted') for(let attempt=0;attempt<2;attempt++) {
        const seedPart=id^Math.imul(attempt+1,0x5b1ce);
        const spliced=p.level==='weighted' ? weightedParts(p,ns,seedPart) : spliceParts(p,ns,seedPart,{layer:2});
        if(!spliced) continue;
        let free=0,placed=0;
        for(const v of spliced.map){if(v<0)free++;else if(v===1)placed++;}
        if(free<5) continue;
        const splicedResult=evaluateShaped(spliced,placed+Math.max(1,Math.round(free*.2)),2,undefined,0);
        if(splicedResult) {yield splicedResult;return;}
      }
      if(junctionPeak) {
        const placeTopology=largeTopology && k>1;
        const offset=[0,-2,2,-4,0,4][(k-1)%6];
        // 非大拓扑路径布局样本量固定 12，denseShare 为前 2/3 高密度段。
        const nMine=12, denseShare=Math.floor(nMine*2/3);
        const mineCounts=Array.from({length:nMine},(_,attempt)=>
          p.mines??Math.round(area*(attempt<denseShare?.32:.24+dense(13)/100)));
        function tryScale(baseScale,grow,adaptMines=false) {
          const scale=Math.max(baseScale,session.closest?.report.clues??0);
          const count=Math.min(target.peak,Math.max(6,scale+offset));
          let extensionBudget=p.level==='dense'?24:16;
          const trials=[];
          for(const [attempt,growthMines] of mineCounts.entries()) {
            const shapeId=id^Math.imul(attempt+1,0x9e3779b9);
            const growth=grow(p,ns,count,shapeId);
            if(growth?.route!=='junction-transfer') continue;
            const graph=growth.extraEdges==null ? topologyOf(ns,growth.givens) : growth;
            if(graph.components!=null && graph.components!==1) continue;
            const {extraEdges}=graph;
            const multiRegions=graph.regions?[...graph.regions.values()].filter(({owners})=>owners.length>=3).length:0;
            trials.push({shapeId,growthMines,growth,extraEdges,multiRegions});
          }
          const {ordered,minimum}=topologyTrials(trials,target.multiPercent);
          // 同一批先走较密的图。合法的删边变体与其余实际布局共用下降顺序。
          const densest=ordered[0];
          if(densest) {
            for(const growth of reduceTopology(ns,densest.growth,densest.shapeId,minimum)) {
              ordered.push({...densest,growth,extraEdges:growth.extraEdges});
            }
            ordered.sort((a,b)=>b.extraEdges-a.extraEdges||(p.level==='dense'&&!placeTopology?(b.multiRegions??0)-(a.multiRegions??0):0));
          }
          for(const {shapeId,growthMines,growth} of ordered) {
            const [start]=finishGrowth(p,ns,shapeId,growthMines,growth,adaptMines && count>=56);
            if(!start) continue;
            const draw=random(shapeId^0x139e);
            const growable=count>=15 ? growthSafeCells(start) : [];
            for(const board of shapedCompletions(p,ns,start.mines,start,shapeId,p.level==='dense'?2:4)) {
              if(duplicate(board)) continue;
              session.constructed++;
              const report=certify(board,k);
              if(report.status==='passed' && report.steps && fits(report)) {
                return {board,report,target,tried:k,passed:session.passed,constructed:session.constructed,route:growth.route};
              }
              if(!growable.length || !extensionBudget || report.status!=='passed' ||
                !atLeast(report,session.closest?.report)) continue;
              const optionsFor=current=>growthOptions(ns,growable,current,start.givens.length,draw,minimum);
              let current=board, currentReport=report, sharedGrowth=0, localBudget=6;
              while(extensionBudget && localBudget) {
                const options=optionsFor(current);
                // 两个连续落点可以共同闭合支路。先检查每步的真实拓扑，再认证合成后的整局。
                if(!sharedGrowth) for(const {board,regions} of options.slice(0,4)) {
                  const next=optionsFor(board)[0];
                  if(next && next.regions>regions) options.push({...next,added:2});
                }
                options.sort(compareGrowthOptions);
                let best;
                for(const {board:extended,added} of options) {
                  if(duplicate(extended)) continue;
                  session.constructed++;
                  extensionBudget--;
                  localBudget--;
                  const steps=sharedGrowth+added;
                  const extension=certify(extended,k,false,undefined,{steps});
                  if(extension.status==='passed' && extension.steps && fits(extension)) {
                    return {board:extended,report:extension,target,tried:k,passed:session.passed,constructed:session.constructed,route:growth.route};
                  }
                  if(extension.status==='passed' && extension.steps && atLeast(extension,currentReport)) {
                    best={board:extended,report:extension,steps};
                    break;
                  }
                  if(!extensionBudget || !localBudget) break;
                }
                if(!best) break;
                current=best.board;
                currentReport=best.report;
                sharedGrowth=best.steps;
              }
            }
          }
        }

        // 先建立可采用的候选，再试探更大的拓扑，两档分别按可构造性调整规模。
        const before=session.constructed;
        const found=placeTopology
          ? tryScale(topologyStart-topologyDownsizing,growTopologyLayout)
          : tryScale(firstPeak-downsizing,growLayout);
        if(found) {yield found;return;}
        if(session.constructed===before) {
          if(placeTopology) topologyDownsizing=Math.min(topologyStart-6,topologyDownsizing+2);
          else downsizing=Math.min(firstPeak-6,downsizing+2);
        }
        if(placeTopology && p.mines==null && widerTopologyStart>topologyStart) {
          const beforeWider=session.constructed;
          const wider=tryScale(widerTopologyStart-widerTopologyDownsizing,growTopologyLayout,true);
          if(wider) {yield wider;return;}
          if(session.constructed===beforeWider) {
            widerTopologyDownsizing=Math.min(widerTopologyStart-topologyStart,widerTopologyDownsizing+2);
          }
        }
        // 密排结构开局（定理 45 的网格布局）：三向交汇数远超随机生长（11×11 上 19-23 vs 4）。
        // 两次 ⌊area×0.17⌋（主密度：正方形与近正方形矩形的认证甜点）+ 一次 ⌊area×0.14⌋
        // （低密度：偏长矩形 10×15/13×11 的认证甜点）。两个面积比例覆盖任意矩形的可行域，
        // 不需要逐尺寸调参；宽高互换的矩形自然得到相同处理。
        // 窄边 ≥16 的棋盘密排认证率趋零，交回随机生长路径。
        // mines 从 denseStart 自身的已配雷数加自由格比例推算，保证 shapedCompletions 有剩余可放。
        if(p.level==='dense' && !placeTopology && Math.min(p.w,p.h)<16) {
          const denseCounts=[Math.floor(ns.length*.17),Math.floor(ns.length*.17),Math.floor(ns.length*.14)];
          for(let attempt=0;attempt<3;attempt++) {
            const denseCount=denseCounts[attempt];
            const denseStart=seedLargeOpening(p,ns,id^Math.imul(attempt+1,0x51ed),denseCount,attempt%2===0,attempt%4>1);
            if(!denseStart) continue;
            const graph=topologyOf(ns,denseStart.givens);
            if(graph.components!==1) continue;
            let free=0,placed=0;
            for(const v of denseStart.map){if(v<0)free++;else if(v===1)placed++;}
            if(free<5) continue;
            const denseMines=placed+Math.max(1,Math.round(free*.38));
            if(denseMines>=ns.length-denseCount) continue;
            const denseResult=evaluateShaped(denseStart,denseMines,2,undefined,0);
            if(denseResult) {yield denseResult;return;}
          }
        }
        const joined=improveSeamRounds(k);
        if(joined) {yield joined;return;}
        yield progress(k);
        continue;
      } else if(denseDefaultRound || growLarge && (multi>0 || target.average>1)) {
        const sizes=[16,18,20,20,24,24,30,36], count=denseDefaultRound?sizes[random(id^0x94ae)(sizes.length)]:target.peak+1+(k%3)*3;
        const growth=denseDefaultRound && k%3===1 && growLayout(p,ns,count,id);
        const [grown]=growth ? finishGrowth(p,ns,id,mines,growth) : [];
        const proposals=[];
        function addProposal(start) {
          if(!start) return;
          const graph=topologyOf(ns,start.givens);
          if(graph.components!==1) return;
          const triples=[...graph.regions.values()].filter(({owners,cells})=>owners.length===3 && cells.length>=2).length;
          proposals.push({start,graph,triples,extraEdges:graph.extraEdges});
        }
        const start=grown??seedLargeOpening(p,ns,id,count,k%3!==0,k%2===0);
        addProposal(start);
        if(denseDefaultRound && minSide<32 && (!start || countSharedIntersections({ns,opening:start.givens})<2)) {
          addProposal(seedLargeOpening(p,ns,id^0xcf73,count,k%3!==0,true));
        }
        if(denseDefaultRound && minSide<32 && k<=8) {
          let regions=Math.max(0,...proposals.map(({triples})=>triples));
          for(let i=0;i<5 && regions<2;i++) {
            const trial=seedLargeOpening(p,ns,id^Math.imul(i+2,0xbad5eed),count,i===1,true);
            addProposal(trial);
            regions=Math.max(regions,proposals.at(-1)?.triples??0);
          }
        }
        // 中等默认棋盘先采样自然长出了三线索接缝的几何，再在该批内比较真实边数。
        const minimumTriples=denseDefaultRound && minSide<32 ? Math.min(2,Math.max(0,...proposals.map(p=>p.triples))) : 0;
        const {ordered,minimum}=topologyTrials(proposals.filter(p=>p.triples>=minimumTriples),target.multiPercent);
        const densest=ordered[0];
        function* denseTrials() {
          if(!densest) return;
          yield densest;
          if(denseDefaultRound && minSide>=32) return;
          const draw=random(id^0x33dc), remaining=ordered.slice(1);
          if(densest.start.dense) {
            for(const alternative of pruneTopology(ns,densest.start.givens,id,minimum)) remaining.push(alternative);
          }
          remaining.sort((a,b)=>b.extraEdges-a.extraEdges);
          for(const trial of remaining) {
            const start=trial.start??projectDenseOpening(ns,{givens:trial.givens,weights:densest.start.weights},draw);
            if(start) yield {...trial,start};
          }
        }
        const tries=denseTrials(), primary=tries.next().value;
        if(primary?.start.dense && minSide<32) {
          const seams=seamPlacements(ns,primary.start,primary.graph,id);
          for(const seam of seams) {
            const result=evaluateShaped(seam,mines,2);
            if(result?.report.openingMinimum) {yield {...result,route:'connected-transfer'};return;}
            break;
          }
        }
        const result=primary && evaluateShaped(primary.start,mines,denseDefaultRound && minSide>=32?4:6,undefined,minimum);
        if(result?.report.openingMinimum) {yield {...result,route:'connected-transfer'};return;}
        for(let i=0;i<2;i++) {
          const alternative=tries.next().value;
          if(!alternative) break;
          const found=evaluateShaped(alternative.start,mines,alternative.graph?6:2,undefined,minimum);
          if(found?.report.openingMinimum) {yield {...found,route:'connected-transfer'};return;}
        }
        if(denseDefaultRound) {yield progress(k);continue;}
      }
      const maxGrowth=Math.min(area-(p.mines??natural)-1,Math.floor((area-1)/2));
      const cappedGrowth=Math.min(maxGrowth,target.peak);
      const tryIntermediate=target.peak>=10 && (k%3===0 || !originalTarget && k%3===1 || target.peak>maxGrowth);
      const growthSize=tryIntermediate ? Math.max(6,Math.floor(cappedGrowth*[.75,1,.6,.9,.5][(k-1)%5])) : target.peak;
      const grown=[];
      if(target.peak>=6 && growthSize>=6 && growthSize<=maxGrowth) {
        const growthDraw=random(id^0x2678);
        const growMore=compact && tryIntermediate;
        const testedSizes=[growthSize, Math.max(6,Math.ceil(cappedGrowth*.75)), Math.max(6,Math.floor(cappedGrowth/2))];
        const attempts=growMore?24:profile%2 && target.peak>=12 ? 4 : 2;
        const extraAttempts=growthSize>=10?3:0;
        const bySize=new Map();
        for(let attempt=-extraAttempts;attempt<attempts;attempt++) {
          const variant=attempt<2 ? growthSize : testedSizes[Math.floor(attempt/3)%testedSizes.length];
          const startCell=attempt<2?undefined:growthDraw(area);
          const shapeId=id^Math.imul(attempt+1,0x9e3779b9);
          const growth=growLayout(p,ns,variant,shapeId,{start:startCell});
          if(!growth) continue;
          const growthMines=p.mines??(attempt<2 ? (tryIntermediate?mines:natural) :
            Math.round(area*(.30+growthDraw(21)/100)));
          const graph=topologyOf(ns,growth.givens);
          if(graph.components!==1) continue;
          if(!bySize.has(variant)) bySize.set(variant,[]);
          bySize.get(variant).push({growth,growthMines,shapeId,placementSeed:attempt<2?id:shapeId,extraEdges:graph.extraEdges});
        }
        for(const [size,trials] of bySize) {
          const {ordered,minimum}=topologyTrials(trials,target.multiPercent);
          for(const {growth,growthMines,shapeId,placementSeed} of ordered) {
            const [start]=finishGrowth(p,ns,placementSeed,growthMines,growth);
            if(!start) continue;
            const share=size>=10 && !denseDefault && shapedGrowthBudget ? random(shapeId^0x139e) : undefined;
            const result=evaluateShaped(start,growthMines,undefined,share,minimum);
            if(result) {yield result;return;}
            if(growthMines===mines) grown.push(start);
          }
        }
      }
      near??=nearbyClues(ns);
      if(shapedCandidate) {
        const {board,report,start,route,requiredGivens}=shapedCandidate;
        const candidate=refine(p,board,report,start,(a,b)=>Number(fits(b))-Number(fits(a)) || compareClosest(a,b),
          fits,directed,refined=>evaluateRefinement(refined,requiredGivens),1);
        if(fits(candidate.report)) {
          yield {board:candidate.board,report:{...candidate.report,trace:[]},target,tried:k,passed:session.passed,constructed:session.constructed,route};
          return;
        }
      }
      let starts=[];
      if(compact || directed && k%2===0) starts=compactOverlap(p,ns,near,id,mines,!!directed);
      if(!starts.length && (!compact || k%3===0 || directed)) starts=seedOpening(p,ns,id,mines,target.peak);
      if(compact && !starts.length) starts=seedCompact(p,ns,near,id,mines);
      const bySize=new Map();
      for(const start of [...grown,...starts]) {
        const graph=topologyOf(ns,start.givens);
        if(graph.components!==1) continue;
        const size=start.givens.length;
        if(!bySize.has(size)) bySize.set(size,[]);
        bySize.get(size).push({start,extraEdges:graph.extraEdges});
      }
      const candidates=[...bySize.values()].flatMap(trials=>topologyTrials(trials,target.multiPercent).ordered);
      for(const {start} of candidates) {
        const board=construct(p,id,ns,mines,start,undefined,directed);
        if(!board) continue;
        session.constructed++;
        if(duplicate(board) || start.givens.some(v=>start.view[v]!==board.clues[v])) continue;
        const report=certify(board,k,true);
        if(report.status==='passed' && report.steps) {
          const candidate=fits(report)?{board,report}:refine(p,board,report,start,compare,fits,directed,evaluateRefinement);
          if(fits(candidate.report)) {
            yield {board:candidate.board,report:{...candidate.report,trace:[]},target,tried:k,passed:session.passed,constructed:session.constructed,route:start.route??(compact?'compact':'grown-transfer')};
            return;
          }
        }
      }
      yield progress(k);
    }
  }

  return {generate};
}

if(typeof module!=='undefined') module.exports=makeGenerationSearch;
