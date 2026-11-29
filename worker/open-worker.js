'use strict';

function openGameWorker(code) {
  const url=URL.createObjectURL(new Blob([`${minesEngineWorkerSource()}\n${code}`],{type:'text/javascript'}));
  try { return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
}
