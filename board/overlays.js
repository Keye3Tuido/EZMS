// 棋盘覆盖层只读取局面和高亮数据，维护笔迹与区域路径。
function makeBoardOverlays({$,contour,inkComponents,inkTrails,inkPath}) {
  const proofDrawing=document.createElementNS('http://www.w3.org/2000/svg','svg');
  proofDrawing.classList.add('board-proof');
  proofDrawing.setAttribute('aria-hidden','true');
  const proofPattern=document.createElementNS(proofDrawing.namespaceURI,'defs');
  const hatch=document.createElementNS(proofDrawing.namespaceURI,'pattern');
  for(const [name,value] of Object.entries({id:'proof-hatch',patternUnits:'userSpaceOnUse',width:6,height:6,patternTransform:'rotate(45)'})) hatch.setAttribute(name,value);
  const hatchLine=document.createElementNS(proofDrawing.namespaceURI,'rect');
  hatchLine.setAttribute('width','2'); hatchLine.setAttribute('height','6');
  hatch.append(hatchLine); proofPattern.append(hatch);
  const inkDrawing=document.createElementNS('http://www.w3.org/2000/svg','svg');
  inkDrawing.classList.add('board-ink');
  inkDrawing.setAttribute('aria-hidden','true');
  const inkLayers=['red','blue'].map(color=>{
    const group=document.createElementNS(inkDrawing.namespaceURI,'g');
    inkDrawing.append(group);
    return {color,group,entries:new Map()};
  });
  let paintedInk='',inkGeometry='';
  const proofKinds=['cancelled','positive','negative','element','selection-positive','selection-negative'];

  function paintInk(game,editing) {
    if(!game) return;
    const red=editing?game.notes.layers.red:game.manual?.marked;
    const blue=game.notes.layers.blue;
    if(!red?.size && !blue.size) {
      if(paintedInk) for(const layer of inkLayers) {
        layer.group.replaceChildren();
        layer.entries.clear();
      }
      paintedInk='';
      return;
    }
    const geometry=boardGeometry();
    if(!geometry) return;
    const {w}=game.board, {width,boardHeight,tile,height,dx,dy,left,top}=geometry;
    const covered=([i])=>game.visible[i]<0;
    const visibleRed=new Map([...(red?.keys()??[])].map(i=>[i,confirmedInk(game,i,editing)]).filter(covered));
    const visibleBlue=[...blue].filter(covered);
    const geometryKey=JSON.stringify([w,geometry]);
    const key=JSON.stringify([geometryKey,[...visibleRed],visibleBlue]);
    if(key===paintedInk) return;
    const resized=geometryKey!==inkGeometry;
    if(resized) inkDrawing.setAttribute('viewBox',`0 0 ${width} ${boardHeight}`);
    const center=i=>[left+i%w*dx,top+Math.floor(i/w)*dy];
    const weight=Math.max(1.2,tile*.054);

    function paintLayer(layer,ink) {
      const {color,group,entries}=layer;
      const next=new Map(), lines=new Map();
      function keep(id,offsets,draw,trails) {
        const previous=entries.get(id);
        if(!resized && previous?.offsets===offsets) {
          next.set(id,previous);
          return;
        }
        previous?.paths.forEach(path=>path.remove());
        const paths=draw().map(d=>{
          const path=document.createElementNS(inkDrawing.namespaceURI,'path');
          path.setAttribute('class',color);
          path.setAttribute('d',d);
          path.setAttribute('stroke-width',weight);
          return path;
        });
        group.append(...paths);
        next.set(id,{paths,offsets,trails});
      }
      for(const [i,{symbol,level}] of ink) {
        if(symbol==='x') {
          const ranked=color==='blue' && level>1;
          keep(`x:${i}:${ranked}`,'',()=>{
            const [x,cy]=center(i), y=ranked?cy-height*.17:cy;
            const r=tile*(ranked?.20:color==='blue'?.29:.36);
            return [`M${x-r},${y-r}L${x+r},${y+r}M${x-r},${y+r}L${x+r},${y-r}`];
          });
        } else if(symbol==='/') {
          if(!lines.has(level)) lines.set(level,[]);
          lines.get(level).push(i);
        }
      }
      for(const [level,cells] of lines) for(const component of inkComponents(cells,w)) {
        // 连片格集合和棋盘宽度不变时，缩放与红蓝错位只影响画法，不需要重选路径。
        const id=`/:${w}:${level}:${component.join(',')}`;
        const trails=entries.get(id)?.trails??inkTrails(component,w);
        const offsets=trails.map(({cells})=>color==='blue' && cells.some(i=>visibleRed.get(i)?.symbol==='/'));
        keep(id,offsets.map(Number).join(''),()=>trails.map(({cells,closed},i)=>
          inkPath(cells.map(center),tile,offsets[i]?tile*.13:0,closed)),trails);
      }
      for(const [id,entry] of entries) if(!next.has(id)) entry.paths.forEach(path=>path.remove());
      layer.entries=next;
    }
    paintLayer(inkLayers[0],visibleRed);
    paintLayer(inkLayers[1],visibleBlue);
    paintedInk=key;
    inkGeometry=geometryKey;
  }
  function boardGeometry() {
    const root=$('board'), style=getComputedStyle(root);
    const columns=style.gridTemplateColumns.split(' ',2).map(parseFloat);
    const rows=style.gridTemplateRows.split(' ',2).map(parseFloat);
    if(columns.length<2 || rows.length<2) return null;
    const tile=columns[1], height=rows[1];
    const dx=tile+parseFloat(style.columnGap), dy=height+parseFloat(style.rowGap);
    const left=columns[0]+dx-tile/2, top=rows[0]+dy-height/2;
    const width=parseFloat(style.width), boardHeight=parseFloat(style.height);
    return Number.isFinite(left+top+dx+dy) ? {width,boardHeight,tile,height,dx,dy,left,top} : null;
  }

  function coefficientDepth(weight=1) {
    const magnitude=Math.abs(weight);
    return magnitude>1 ? .66*(magnitude-1)/(magnitude+1) : 0;
  }

  function paintProofAreas(game,activeAreaPreview) {
    if(!activeAreaPreview || !game) { proofDrawing.replaceChildren(); return; }
    const geo=boardGeometry();
    if(!geo) return;
    const {w,h}=game.board, {width,boardHeight,tile,height,dx,dy,left,top}=geo;
    const step=Math.min(tile,height);
    const grid={x:left-dx/2,y:top-dy/2,dx,dy,radius:Math.min(6,step*.16),inset:Math.min(1.75,step*.1)};
    const paths=document.createDocumentFragment();
    const {areas,weights}=activeAreaPreview;
    const [,positive,negative]=areas;
    const overlaps=positive?.size && negative?.size && [...negative].some(cell=>positive.has(cell));
    // 内收黄色轮廓，在共边处也留出完整的紫色描边和底色。
    const innerGrid=overlaps?{...grid,inset:grid.inset+Math.max(2,step*.1)}:grid;
    // 紫色斜接只应被它外面的黄色格阻断。
    const outerOpposing=overlaps?new Set([...negative].filter(cell=>!positive.has(cell))):negative;
    const append=(kind,d,parent=paths)=>{
      const path=document.createElementNS(proofDrawing.namespaceURI,'path');
      path.setAttribute('class',kind);
      path.setAttribute('d',d);
      path.setAttribute('fill-rule','evenodd');
      parent.append(path);
      return path;
    };
    for(const [i,kind] of proofKinds.entries()) {
      const cells=areas[i];
      if(!cells?.size) continue;
      const opposite={positive:2,negative:1,'selection-positive':5,'selection-negative':4}[kind];
      const opposing=kind==='positive'?outerOpposing:areas[opposite];
      const d=contour(cells,w,h,kind==='negative'?innerGrid:grid,opposing);
      append(kind,d);
      if(weights?.size && kind!=='cancelled') {
        const shades=new Map();
        for(const cell of cells) {
          const magnitude=Math.abs(weights.get(cell)??1);
          if(magnitude<=1) continue;
          const x=grid.x+(cell%w)*dx, y=grid.y+Math.floor(cell/w)*dy;
          const square=`M${x},${y}H${x+dx}V${y+dy}H${x}Z`;
          shades.set(magnitude,(shades.get(magnitude)??'')+square);
        }
        if(shades.size) {
          // Clip the shading to the shared contour so adjacent weights do not create extra borders.
          const clip=document.createElementNS(proofDrawing.namespaceURI,'clipPath');
          const shading=document.createElementNS(proofDrawing.namespaceURI,'g');
          const clipId=`${kind}-clip`;
          clip.setAttribute('id',clipId);
          append('',d,clip).setAttribute('clip-rule','evenodd');
          shading.setAttribute('clip-path',`url(#${clipId})`);
          for(const [magnitude,squares] of shades) {
            append(`${kind}-shade`,squares,shading).setAttribute('fill-opacity',coefficientDepth(magnitude));
          }
          paths.append(clip,shading);
        }
      }
      if(kind==='element') append('element-hatch',d);
      append(`${kind} boundary`,d);
    }
    proofDrawing.setAttribute('viewBox',`0 0 ${width} ${boardHeight}`);
    proofDrawing.replaceChildren(proofPattern,paths);
  }

  function confirmedInk(g,i,editing) {
    const kind=g.manual?.marked.get(i);
    return kind?{symbol:kind==='mine'?'x':'/',level:0}:editing?g.notes.layers.red.get(i):undefined;
  }

  return {proofDrawing,inkDrawing,paintInk,paintProofAreas,confirmedInk,coefficientDepth};
}
