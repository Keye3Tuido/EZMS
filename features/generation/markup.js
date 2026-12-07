'use strict';

const generationMarkup = {
  'generation-settings': `
    <form id="settings" class="settings" autocomplete="off" novalidate aria-label="棋局设置">
      <label>宽度<input id="width" type="number" min="5" value="5" required></label>
      <label>高度<input id="height" type="number" min="5" value="5" required></label>
      <div class="form-actions"><button id="generate" class="primary" type="submit">生成棋局</button><button id="cancel" type="button" class="is-inactive" aria-hidden="true" disabled>取消</button></div>
      <fieldset id="difficultyLevel" class="level-switch">
        <legend>难度</legend>
        <label title="普通：全部 ±1 推理；每次生成抽取目标线索数，取贴近目标的局面"><input id="levelNormal" type="radio" name="level" value="normal" checked>普通</label>
        <label title="网络：纯二部随机生长局面；每次生成在线索带上抽取目标，取贴近目标的局面"><input id="levelNetwork" type="radio" name="level" value="network">网络</label>
        <label title="权解：尽量构造最多的加权线性局面，加权线性步数优先，其次峰值线索数，再次最难一轮"><input id="levelWeighted" type="radio" name="level" value="weighted">权解</label>
        <label title="数推：构造最多的整数推理局面，整数推理步数优先，其次峰值线索数，再次最难一轮"><input id="levelInteger" type="radio" name="level" value="integer">数推</label>
        <label title="密排：采用密排构造，单步多集合推理数最多的局面，其次最难一轮"><input id="levelDense" type="radio" name="level" value="dense">密排</label>
      </fieldset>
    </form>
`,
  'start-candidate': `
          <button id="useCandidate" type="button" class="primary start-candidate" aria-describedby="status candidateHint" disabled><svg class="icon" aria-hidden="true"><use href="#play"/></svg>开局</button>
          <p id="candidateHint" class="start-hint">搜索越久，棋局难度可能越高</p>
`,
  'search-card': `
          <div id="searchCard" class="board-card search-card" hidden>
            <div class="search-summary">
              <p id="status" class="status" role="status" tabindex="0"></p>
            </div>
          </div>
`
};
