function makeProofFormat() {
  function column(n) {
    let label='';
    for(n++;n>0;n=Math.floor((n-1)/26)) label=String.fromCharCode(65+(n-1)%26)+label;
    return label;
  }
  const coordinate = (v,w) => `${column(v%w)}${Math.floor(v/w)+1}`;

  function rectangleLabel([left,top,right,bottom],w) {
    const first=coordinate(top*w+left,w), last=coordinate((bottom-1)*w+right-1,w);
    return first===last?first:`${first}:${last}`;
  }

  function cellBounds(cells,w) {
    let left=w,right=0,top=Infinity,bottom=0;
    for(const v of cells) {
      const x=v%w, y=Math.floor(v/w);
      left=Math.min(left,x); right=Math.max(right,x);
      top=Math.min(top,y); bottom=Math.max(bottom,y);
    }
    return [left,top,right+1,bottom+1];
  }

  function rectangleBounds(cells,w,visible) {
    if(!cells.length) return;
    const bounds=cellBounds(cells,w);
    const [left,top,right,bottom]=bounds;
    const targets=new Set(cells);
    for(let y=top;y<bottom;y++) for(let x=left;x<right;x++) {
      const cell=y*w+x;
      if(!targets.has(cell) && !(visible?.[cell]>=0)) return;
    }
    return bounds;
  }

  function label(cells,w,h,visible,{namedRegions=true}={}) {
    if(!Array.isArray(cells)) cells=[...cells];
    if(cells.length<=1) return cells.length?coordinate(cells[0],w):'';
    const bounds=rectangleBounds(cells,w,visible);
    if(!bounds) return [...cells].sort((a,b)=>a-b).map(v=>coordinate(v,w)).join('');
    const [left,top,right,bottom]=bounds;
    if(namedRegions) {
      if(left===0 && right===w && top===0 && bottom===h) return '全盘';
      if(left===0 && right===w && bottom===top+1) return `第${top+1}行`;
      if(top===0 && bottom===h && right===left+1) return `${column(left)}列`;
    }
    return rectangleLabel(bounds,w);
  }

  function regions(cells,w,h,visible) {
    const remaining=new Set(cells);
    const targets=new Set(remaining);
    const result=[];
    let checks=12000;
    while (remaining.size>1) {
      let best;
      const [firstCol,,lastCol,lastRow]=cellBounds(remaining,w);
      const width=lastCol-firstCol, rowEnd=Math.min(lastRow,h);
      // Open padding above the first target in a rectangle only increases its area.
      const startRows=[...new Set(Array.from(remaining,v=>Math.floor(v/w)))].sort((a,b)=>a-b);
      search: for (const top of startRows) {
        const counts=Array(width).fill(0);
        let availableColumns=width;
        for (let bottom=top; bottom<rowEnd && availableColumns; bottom++) {
          let left=-1, right=-1, count=0;
          for (let c=0; c<=width; c++) {
            if (checks--===0) break search;
            if (c<width && counts[c]>=0) {
              const v=bottom*w+firstCol+c;
              if (remaining.has(v)) counts[c]++;
              else if (!(visible?.[v]>=0) || targets.has(v)) {
                counts[c]=-1;
                availableColumns--;
              }
            }
            if (c<width && counts[c]>=0) {
              if (counts[c]) {
                if (left<0) left=firstCol+c;
                right=firstCol+c;
                count+=counts[c];
              }
            } else {
              const area=(bottom-top+1)*(right-left+1);
              if (count>1 && (!best || count>best.count || (count===best.count && area<best.area))) {
                best={top,bottom,left,right,count,area};
                if (count===remaining.size) break search;
              }
              left=right=-1;
              count=0;
            }
          }
        }
      }
      if(checks<0) break;
      if (!best) break;
      const group=[];
      for (let r=best.top; r<=best.bottom; r++) for (let c=best.left; c<=best.right; c++) {
        const v=r*w+c;
        if (remaining.delete(v)) group.push(v);
      }
      result.push(group);
    }
    if(checks<0) {
      // Bound the search for compact labels. Consecutive cells in a row still describe the exact remaining region.
      let run=[];
      for(const cell of [...remaining].sort((a,b)=>a-b)) {
        if(run.at(-1)+1!==cell || cell%w===0) {
          run=[];
          result.push(run);
        }
        run.push(cell);
      }
    } else for (const v of remaining) result.push([v]);
    return result.sort((a,b)=>a[0]-b[0]);
  }

  function terms(raw,groups) {
    const weights = new Map(raw);
    const result = [];
    for (const group of groups) {
      const c = weights.get(group[0]);
      if (!c || !group.every(v => weights.get(v) === c)) continue;
      result.push({coefficient:c,cells:group});
      for (const v of group) weights.delete(v);
    }
    for (const [v,c] of weights) if (c) result.push({coefficient:c,cells:[v]});
    return result.sort((a,b)=>Number(b.coefficient>0)-Number(a.coefficient>0) || a.cells[0]-b.cells[0]);
  }

  const relation = (sign,rhs) => ({sign,constant:Math.abs(rhs),constantFirst:rhs<0});

  function comparison(raw,sign,rhs,groups) {
    const shown=relation(sign,rhs);
    return {...shown,terms:terms(shown.constantFirst ? raw.map(([v,c])=>[v,-c]) : raw,groups)};
  }

  function referenceTerms(refs,resultReflected=false) {
    const totals=new Map();
    for (const {id,k,reflected} of refs) totals.set(id,(totals.get(id)??0)+k*(reflected?-1:1));
    return [...totals].filter(([,k])=>k).map(([id,k])=>({id,k:resultReflected?-k:k}))
      .sort((a,b)=>Number(b.k>0)-Number(a.k>0))
      .map(({id,k},i)=>({id,operator:k<0?'−':i?'+':'',factor:Math.abs(k)===1?'':String(Math.abs(k))}));
  }

  function summands(node) {
    // A rounded bound is a new premise, not another sum of clue regions.
    return node.kind==='sum' ? [...summands(node.a),...summands(node.b)] : [node];
  }

  function cancellation(inputs,reflected=false) {
    const covered=new Map();
    for (const terms of inputs) for (const [cell,weight] of terms) {
      if (!weight) continue;
      const c=reflected?-weight:weight;
      const area=covered.get(cell)??{net:0,both:0};
      area.net+=c;
      area.both|=c>0?1:2;
      covered.set(cell,area);
    }
    const result={cancelled:[],positive:[],negative:[],weights:new Map()};
    for (const [cell,{net,both}] of covered) {
      if (net) {
        result.weights.set(cell,net);
        (net>0?result.positive:result.negative).push(cell);
      } else if (both===3) result.cancelled.push(cell);
    }
    return result;
  }

  function fixedCells(raw,sign,rhs) {
    let min=0, max=0;
    for(const [,c] of raw) {
      min+=Math.min(0,c);
      max+=Math.max(0,c);
    }
    const below=sign==='≥'||sign==='>' ? Infinity : rhs-min-Number(sign==='<');
    const above=sign==='≤'||sign==='<' ? Infinity : max-rhs-Number(sign==='>');
    if(below<0 || above<0) return [];
    // Leaving either extreme costs the absolute weight of the cell.
    return raw.flatMap(([v,c])=>Math.abs(c)>below ? [[v,Number(c<0)]]
      : Math.abs(c)>above ? [[v,Number(c>0)]] : []);
  }

  function isolateConclusion(raw,sign,rhs,cells,value) {
    const targets=new Set(Array.isArray(cells)?cells:[cells]);
    const [,weight]=raw.find(([v])=>targets.has(v));
    const direction=Math.sign(weight);
    // 目标格同号。左侧提取最小权重，其余权重留在右侧。
    const divisor=raw.reduce((smallest,[v,c])=>targets.has(v)?Math.min(smallest,direction*c):smallest,Math.abs(weight));
    const constant=direction*rhs;
    const terms=raw.map(([v,c])=>[v,(targets.has(v)?divisor:0)-direction*c]).filter(([,c])=>c);
    const upper=value===0, bound=upper?'≤':'≥';
    const strict=sign==='<' || sign==='>';
    const relation=sign==='='?'=':strict?(upper?'<':'>'):bound;
    const limit=terms.reduce((sum,[,c])=>sum+(upper?Math.max(0,c):Math.min(0,c)),constant);
    return {divisor,constant,terms,relation,bound,limit};
  }

  const rounding = reflected => reflected ? '向上取整' : '向下取整';

  function simplifyInequality(node) {
    if (node.row) return node;
    const a=simplifyInequality(node.a);
    if (node.kind==='sum') {
      const b=simplifyInequality(node.b);
      return a===node.a && b===node.b ? node : {...node,a,b,rhs:a.rhs+b.rhs};
    }
    const rhs=Math.floor(a.rhs/2);
    // Keep the stronger premise when rounding cannot tighten the same sum.
    if (a.rhs<=rhs && node.terms.length===a.terms.length &&
        node.terms.every(([v,c],i)=>v===a.terms[i][0] && c===a.terms[i][1])) return a;
    return a===node.a ? node : {...node,a,rhs};
  }

  function lineIdentity(raw,sign,rhs) {
    const ordered=raw.slice().sort(([a],[b])=>a-b);
    const flipped=sign==='≥' || (sign==='=' && ordered[0]?.[1]<0);
    return {flipped,key:JSON.stringify([
      flipped?ordered.map(([v,c])=>[v,-c]):ordered,sign==='='?'=':'≤',flipped?-rhs:rhs
    ])};
  }

  function usedLines(lines) {
    const needed=new Set();
    for (let i=lines.length-1;i>=0;i--) {
      if (!lines[i].keep && !needed.has(i+1)) continue;
      needed.add(i+1);
      for (const id of lines[i].refs) needed.add(id);
    }
    return [...needed].sort((a,b)=>a-b);
  }

  return {column,coordinate,rectangleBounds,rectangleLabel,label,regions,terms,relation,comparison,referenceTerms,summands,cancellation,fixedCells,isolateConclusion,rounding,simplifyInequality,lineIdentity,usedLines};
}

if (typeof module !== 'undefined') module.exports = makeProofFormat();
