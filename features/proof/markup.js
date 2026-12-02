'use strict';

const proofMarkup = {
  'reason-pane': `
      <aside class="reason-slot" aria-label="推导与推理指标">
        <button id="openReasonPanel" type="button" class="icon-button" title="展开当前推理" aria-label="展开当前推理" aria-controls="reasonStatus" aria-expanded="false" inert><svg class="icon" aria-hidden="true"><use href="#panelChevron"/></svg></button>
        <div class="reason-fold"><div class="reason-content">
        <section id="reasonStatus" class="reason-status" aria-labelledby="reason-status-title">
          <div class="reason-status-head"><h2 id="reason-status-title">当前推理</h2><div class="reason-panel-tools"><button id="expandPosition" type="button" hidden><svg class="icon" aria-hidden="true"><use href="#eye"/></svg>开扩</button><button type="button" class="icon-button" data-collapse-reason title="折叠当前推理" aria-label="折叠当前推理" aria-controls="reasonStatus" aria-expanded="true"><svg class="icon" aria-hidden="true"><use href="#panelChevron"/></svg></button></div></div>
          <p id="currentStatus" class="status" role="status">暂无棋局</p>
          <div class="metrics-card step-card">
          <p class="metrics-caption">本步</p>
          <dl class="metrics current-metrics" aria-label="本步推理">
            <div><dt>必安全</dt><dd id="currentSafe">—</dd></div>
            <div><dt>必雷</dt><dd id="currentMines">—</dd></div>
            <div><dt id="currentClueLabel" title="红标作为已知条件，不计入线索数">本步最少线索</dt><dd id="currentClues">—</dd></div>
            <div><dt id="currentMultiSetLabel" title="本步推导所用线索里，被至少 3 条线索共同覆盖的未知区域数；已确认的格不计">本步多集合数</dt><dd id="currentMultiSets">—</dd></div>
          </dl>
          </div>
          <div class="metrics-card game-card">
          <p class="metrics-caption">本局</p>
          <dl class="metrics current-metrics" aria-label="本局推理指标">
            <div><dt title="从初始盘面无猜通关的回放中，各步最少线索数的最大值">峰值线索数</dt><dd id="peakClues">—</dd></div>
            <div><dt title="从初始盘面无猜通关的回放中，单步推导所用线索里，被至少 3 条线索共同覆盖的区域数的最大值">单步多集合数</dt><dd id="multiSets">—</dd></div>
            <div><dt title="从初始盘面无猜通关的回放中，最少需要 3 条或更多线索的步骤数">多线索推理回合</dt><dd id="multiSteps">—</dd></div>
            <div><dt title="从初始盘面无猜通关的回放中，最少需要 3 条或更多线索的步骤占比">多线索推理占比</dt><dd id="multiClueRatio">—</dd></div>
            <div><dt title="从当前盘面和已确认红标出发，各剩余推导步骤最少线索数的平均值">余局平均线索</dt><dd id="averageClues">—</dd></div>
          </dl>
          </div>
          <p id="verificationStatus" class="muted" role="status"></p>
        </section>
        <section id="proofPane" class="proof-pane" aria-labelledby="proof-title" inert>
          <div class="panel-head"><h2 id="proof-title">推导</h2>
            <div id="proofStyles" class="mode-switch proof-styles" role="group" aria-label="推导模式" hidden>
              <button type="button" id="proofCore" aria-pressed="true" aria-controls="proof">核心</button>
              <button type="button" id="proofChain" aria-pressed="false" aria-controls="proof">推导链</button>
            </div>
            <div class="reason-panel-tools"><button type="button" class="icon-button" data-collapse-reason title="折叠推导与推理指标" aria-label="折叠推导与推理指标" aria-controls="reasonStatus proofPane" aria-expanded="true"><svg class="icon" aria-hidden="true"><use href="#panelChevron"/></svg></button><button type="button" id="closeProof" class="icon-button" title="关闭推导" aria-label="关闭推导"><svg class="icon" aria-hidden="true"><use href="#closeIcon"/></svg></button></div>
          </div>
          <div id="proof" class="proof">
            <p id="proofProgress" class="proof-verification-status" role="status"></p>
            <div id="proofContent" aria-live="polite"></div>
          </div>
        </section>
        </div></div>
      </aside>
`,
  'reason-launcher': `
    <button type="button" id="reasonMenu" class="orb launcher" title="推理工具" aria-label="推理工具" aria-expanded="false" aria-controls="reasonFlower"><svg class="icon" aria-hidden="true"><use href="#hintIcon"/></svg></button>
`,
  'reason-menu': `
  <div id="reasonFlower" class="radial flower" role="group" aria-label="推理工具" inert>
    <svg class="radial-track" viewBox="-134 -138 268 240" aria-hidden="true"><defs><linearGradient id="reasonArc" gradientUnits="userSpaceOnUse" x1="-66" y1="0" x2="66" y2="0"><stop stop-color="#4d78ec"/><stop offset=".5" stop-color="#7758d2"/><stop offset="1" stop-color="#ce6260"/></linearGradient></defs><path id="reasonTrack" pathLength="1" stroke="url(#reasonArc)"/></svg>
    <button type="button" id="focus" class="orb petal" aria-pressed="false"><svg class="icon" aria-hidden="true"><use href="#hintIcon"/></svg><span>显示线索</span></button>
    <button type="button" id="hint" class="orb petal" aria-pressed="false"><svg class="icon" aria-hidden="true"><use href="#formulaIcon"/></svg><span>显示推导</span></button>
    <button type="button" id="answers" class="orb petal" aria-pressed="false"><svg class="icon" aria-hidden="true"><use href="#eye"/></svg><span>答案</span></button>
    <button type="button" id="apply" class="orb petal"><svg class="icon" aria-hidden="true"><use href="#stepIcon"/></svg>求解一步</button>
    <button type="button" id="solve" class="orb petal"><svg class="icon" aria-hidden="true"><use href="#play"/></svg><span>自动求解</span></button>
  </div>
`
};
