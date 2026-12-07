'use strict';

function makeDimensionsReader({$,dimensionsOk}) {
  // 生成棋局时边长下限由调用方传入；编辑器允许更小的自定草稿。
  return function readDimensions(width,height,minSide=1) {
    const integer = (id,name) => {
      const v = $(id).valueAsNumber;
      if (!Number.isSafeInteger(v) || v < 1) { $(id).focus(); throw Error(`${name}须为正整数。`); }
      if (v < minSide) { $(id).focus(); throw Error(`${name}至少为 ${minSide}。`); }
      return v;
    };
    const w=integer(width,'宽度'), h=integer(height,'高度');
    if(!dimensionsOk(w,h)) throw Error('棋盘面积超出浏览器可表示的范围。');
    return {w,h};
  };
}

if(typeof module!=='undefined') module.exports=makeDimensionsReader;
