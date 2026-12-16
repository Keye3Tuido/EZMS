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
`,
  // pure 模式的信息栏、状态栏、两个按钮和盖在棋盘上的倒计时；只在 pure 模式显示（styles/pure.css）。
  'pure-panel': `
          <aside id="purePanel" class="pure-panel" aria-label="弹幕扫雷">
            <dl class="pure-head">
              <div><dt>棋盘</dt><dd id="pureSize">—</dd></div>
              <div class="pure-seed"><dt>种子</dt><dd id="pureSeed">—</dd></div>
              <div><dt>剩余雷数</dt><dd id="pureRemaining">—</dd></div>
              <div><dt>用时</dt><dd id="pureTime" role="timer">0:00</dd></div>
              <div><dt>错误点击</dt><dd id="pureWrong">0</dd></div>
              <div class="pure-round"><dt>本轮进度</dt><dd><span id="pureRoundText">—</span><progress id="pureProgress" max="1" value="0" aria-label="本轮确认进度"></progress></dd></div>
            </dl>
            <div id="pureStatus" class="pure-status"></div>
            <div class="pure-actions">
              <button type="button" id="pureHint"><svg class="icon" aria-hidden="true"><use href="#hintIcon"/></svg>提示</button>
              <button type="button" id="pureSolveOne" class="primary"><svg class="icon" aria-hidden="true"><use href="#stepIcon"/></svg>求解一格</button>
            </div>
            <div id="pureCountdown" class="pure-countdown" role="timer" aria-label="倒计时" hidden>
              <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="pure-countdown-track" cx="50" cy="50" r="44" pathLength="100"/><circle class="pure-countdown-ring" cx="50" cy="50" r="44" pathLength="100"/></svg>
              <b id="pureCountdownNumber" data-countdown-number></b>
            </div>
          </aside>
`
};
