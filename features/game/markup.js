'use strict';

const gameMarkup = {
  'game-time': `
          <span id="gameTime" class="counter" title="用时（秒）"><svg class="icon" aria-hidden="true"><use href="#clock"/></svg><b id="time" aria-label="用时（秒）">0</b></span>
`,
  'restart-game': `
          <button type="button" id="restart" class="icon-button" title="重开本局" aria-label="重开本局"><svg class="icon" aria-hidden="true"><use href="#restartIcon"/></svg></button>
`,
  'operation-card': `
          <div id="operationCard" class="board-card operation-card">
            <p id="operationText" class="status" role="status">等待生成或导入棋局</p>
            <div id="operationRound" class="operation-round" hidden>
              <div class="round-feedback">
                <p id="roundText" class="status" role="status"></p>
                <progress id="roundProgress" max="1" value="0" aria-label="本轮确认进度"></progress>
              </div>
              <button type="button" id="commitMarks" class="primary" hidden disabled>开格并插旗</button>
            </div>
          </div>
`
};
