'use strict';

function openWorkerSource(code) {
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  try { return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
}

function openGameWorker(code) {
  return openWorkerSource(`${minesEngineWorkerSource()}\n${code}`);
}
