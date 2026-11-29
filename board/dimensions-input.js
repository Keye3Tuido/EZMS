'use strict';

function makeDimensionsReader({$,dimensionsOk}) {
  return function readDimensions(width,height) {
    const integer = (id,name) => {
      const v = $(id).valueAsNumber;
      if (!Number.isSafeInteger(v) || v < 1) { $(id).focus(); throw Error(`${name}须为正整数。`); }
      return v;
    };
    const w=integer(width,'宽度'), h=integer(height,'高度');
    if(!dimensionsOk(w,h)) throw Error('棋盘面积超出浏览器可表示的范围。');
    return {w,h};
  };
}

if(typeof module!=='undefined') module.exports=makeDimensionsReader;
