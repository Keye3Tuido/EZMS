'use strict';

function makeSeedView({$}) {
  function controls({game,locked,draftMinesValid,draftTotals}) {
    $('importPosition').disabled=locked;
    // 旧值经核验后不可用时，先选一个可行值。未算完的草稿仍可保存。
    $('exportPosition').disabled=locked || !game || !draftMinesValid && draftTotals?.status==='complete';
  }

  return {controls};
}

if(typeof module!=='undefined') module.exports=makeSeedView;
