'use strict';

const generationMarkup = {
  'generation-settings': `
    <form id="settings" class="settings" autocomplete="off" novalidate aria-label="棋局设置">
      <label>宽度<input id="width" type="number" min="1" value="5" required></label>
      <label>高度<input id="height" type="number" min="1" value="5" required></label>
      <div class="form-actions"><button id="generate" class="primary" type="submit">生成棋局</button><button id="cancel" type="button" class="is-inactive" aria-hidden="true" disabled>取消</button></div>
      <div class="advanced" id="difficultySettings">
        <button id="difficultyToggle" type="button" aria-expanded="false" aria-controls="difficultyOptions"><svg class="icon" aria-hidden="true"><use href="#panelChevron"/></svg>难度设置</button>
        <div id="difficultyOptions" inert>
          <label title="整局各步骤经验证的最少线索数的平均值">平均最少线索下限<input id="minAverage" type="number" min="1" step="any"></label>
          <label title="最少需要三条或更多线索的步骤，占整条解法的比例">多线索步骤占比下限 (%)<input id="minMultiPercent" type="number" min="0" max="100" step="any"></label>
          <label title="至少有一步经验证需要这么多条线索">峰值线索数下限<input id="minPeakClues" type="number" min="1" step="1"></label>
        </div>
      </div>
    </form>
`,
  'search-card': `
          <div id="searchCard" class="board-card search-card" hidden>
            <div class="search-summary">
              <p id="status" class="status" role="status" tabindex="0"></p>
              <button id="useCandidate" type="button" aria-describedby="status candidateShortfall" disabled>停止并采用候选</button>
            </div>
            <p id="candidateShortfall" class="status" role="status" hidden></p>
          </div>
`
};
