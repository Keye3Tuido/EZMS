'use strict';

// 把一批核心存进核心库（engine/cores）：逐个判定层次与最小性，按对称归一去重（含库中已有的），
// 写成 engine/cores/blocks/<名字>.js，并登记到 blocks/index.js 与 index.html（页面始终加载）；
// 带 --shards n 时按线索数均匀分成 n 片，写成 engine/cores/shards/<名字>-<序号>.js，登记到 shards/index.js，
// 页面每次权解档搜索随机加载其中一片（features/generation/core-shards.js）。
// 用法：node scripts/cores/add-block.cjs <输入.json> --layer weighted --name <块名> [--shards n] [--note 说明] [--no-verify]
// 输入为核心文本数组，或 harvest.cjs / enumerate.cjs 输出的 {layer,cores:[...]}。
const fs=require('node:fs'), path=require('node:path');
const {layerOf,judge,canonical,playShare}=require('./judge.cjs');
const root=path.join(__dirname,'..','..'), blocksDir=path.join(root,'engine','cores','blocks'), shardsDir=path.join(root,'engine','cores','shards');

function args(argv) {
  const out={input:null,layer:null,name:null,note:'',verify:true,shards:0};
  for(let i=0;i<argv.length;i++) {
    const a=argv[i];
    if(a==='--layer') out.layer=argv[++i];
    else if(a==='--name') out.name=argv[++i];
    else if(a==='--note') out.note=argv[++i];
    else if(a==='--shards') out.shards=+argv[++i];
    else if(a==='--no-verify') out.verify=false;
    else out.input=a;
  }
  return out;
}

// 核心块的源码：每行放若干个核心，使整个文件不超过约 400 行（scripts/check-architecture.cjs 限 500 行）。
function blockSource({layer,name,list,verify=true,note='',shard=false}) {
  const perLine=Math.max(1,Math.ceil(list.length/400)), lines=[];
  for(let i=0;i<list.length;i+=perLine) lines.push('  '+list.slice(i,i+perLine).map(t=>JSON.stringify(t)).join(','));
  return `'use strict';

// 核心块，由 scripts/cores/add-block.cjs 写入，请勿手改。
// 层次 ${layer}，${list.length} 个核心${verify?'，已逐个复核层次与最小性':''}。${note}
${shard ? "(block=>{if(typeof module!=='undefined') module.exports=block; else (globalThis.coreShards??={})[block.name]=block;})({"
  : "(block=>{if(typeof module!=='undefined') module.exports=block; else (globalThis.coreBlocks??=[]).push(block);})({"}
layer:'${layer}',name:'${name}',canonical:true,cores:[
${lines.join(',\n')}
]});
`;
}

function addBlock({input,layer,name,note='',verify=true,shards=0}) {
  const data=JSON.parse(fs.readFileSync(input,'utf8'));
  const cores=Array.isArray(data) ? data : data.cores;
  layer??=data.layer;
  if(!(layer in layerOf)) throw new Error(`层次须为 ${Object.keys(layerOf).join('、')}`);
  if(!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('块名只用小写字母、数字与连字符');
  if(shards && !(Number.isInteger(shards) && shards>=2 && shards<=64)) throw new Error('--shards 须为 2～64 的整数');
  const file=path.join(blocksDir,`${name}.js`);
  if(fs.existsSync(file) || fs.existsSync(path.join(shardsDir,`${name}-0.js`))) throw new Error(`块 ${name} 已存在`);
  const stored=[...require(path.join(blocksDir,'index.js')),...require(path.join(shardsDir,'index.js'))];
  const existing=new Set(stored.filter(b=>b.layer===layer).flatMap(b=>b.cores).map(canonical));
  const kept=new Map(), skipped={duplicate:0,layer:0,minimal:0,opens:0,format:0};
  for(const text of cores) {
    if(typeof text!=='string' || !/^[0*. /]+$/.test(text) || !text.includes('0')) {skipped.format++;continue;}
    const key=canonical(text);
    if(existing.has(key) || kept.has(key)) {skipped.duplicate++;continue;}
    if(verify) {
      const r=judge(key);
      if(r.layer!==layerOf[layer]) {skipped.layer++;continue;}
      if(!r.minimal) {skipped.minimal++;continue;}
      // 加权核心还须在模拟实战中仍常出现加权推导：核心外随机布雷，±1 先推出的格翻开后，其余格可能也能用 ±1 推出。
      // 阈值 0.25 按 466 个核心与 12×12 实际补全的对照选定（docs/cores-enumeration.md §8）。
      if(layer==='weighted' && playShare(key)<0.25) {skipped.opens++;continue;}
    }
    kept.set(key,key);
  }
  if(!kept.size) return {name,added:0,skipped};
  const list=[...kept.values()].sort((a,b)=>a.split('0').length-b.split('0').length || a.length-b.length || (a<b?-1:1));
  if(shards) return writeShards({layer,name,list,verify,note,shards,skipped});
  // 先算好三份新内容并逐个校验，全部可写时才写入，避免核心库只更新一半。
  const indexFile=path.join(blocksDir,'index.js'), index=fs.readFileSync(indexFile,'utf8');
  const nextIndex=index.replace(/\n\];\n$/,`\n  require('./${name}'),\n];\n`);
  if(nextIndex===index) throw new Error('blocks/index.js 不以 ]; 结尾，无法登记新块');
  const html=path.join(root,'index.html'), page=fs.readFileSync(html,'utf8'), marker='  <!-- 核心块：scripts/cores/add-block.cjs 在此行之前加入新块 -->';
  if(page.split(marker).length!==2) throw new Error('index.html 缺少核心块标记或标记不唯一');
  const nextPage=page.replace(marker,`  <script defer src="engine/cores/blocks/${name}.js"></script>\n${marker}`);
  fs.writeFileSync(file,blockSource({layer,name,list,verify,note}));
  fs.writeFileSync(indexFile,nextIndex);
  fs.writeFileSync(html,nextPage);
  return {name,added:list.length,skipped};
}

// 按线索数排序后轮流分配，使每片的线索数分布相同；先校验登记文件，再写入。
function writeShards({layer,name,list,verify,note,shards,skipped}) {
  const indexFile=path.join(shardsDir,'index.js'), index=fs.readFileSync(indexFile,'utf8');
  const names=Array.from({length:shards},(_,i)=>`${name}-${i}`);
  const nextIndex=index.replace(/\n\]\);\n$/,`\n${names.map(n=>`  '${n}',`).join('\n')}\n]);\n`);
  if(nextIndex===index) throw new Error('shards/index.js 不以 ]); 结尾，无法登记新分片');
  const parts=names.map((n,i)=>list.filter((_,j)=>j%shards===i));
  names.forEach((n,i)=>fs.writeFileSync(path.join(shardsDir,`${n}.js`),
    blockSource({layer,name:n,list:parts[i],verify,note:`${note}（共 ${shards} 片，第 ${i} 片）`,shard:true})));
  fs.writeFileSync(indexFile,nextIndex);
  return {name,added:list.length,shards:parts.map(p=>p.length),skipped};
}

if(require.main===module) {
  try {console.log(JSON.stringify(addBlock(args(process.argv.slice(2)))));}
  catch(error) {console.error(error.message);process.exitCode=1;}
}

module.exports={addBlock,blockSource};
