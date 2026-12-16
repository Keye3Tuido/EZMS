'use strict';

// 架构检查：代码文件不超过 500 行；页面脚本只依赖同层或更低层的模块。
// 层次自低到高：engine → board、shell、worker → features → app.js、anm。
// 页面脚本是全局工厂函数，依赖以「引用其他文件定义的顶层名字」计。
const {execFileSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');

const root=join(__dirname,'..');
const limit=500;
const code=/\.(js|cjs|mjs|java|py|sh|css|html)$/;
const rank={engine:0,board:1,shell:1,worker:1,features:2,'app.js':3,anm:3};

function files() {
  return execFileSync('git',['ls-files','-co','--exclude-standard'],{cwd:root,encoding:'utf8'})
    .split('\n').filter(f=>f && code.test(f));
}

function longFiles(list=files()) {
  return list.map(f=>[f,readFileSync(join(root,f),'utf8').split('\n').length-1]).filter(([,n])=>n>limit);
}

function strip(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:\\'"`])\/\/.*$/gm,'$1').replace(/'(?:\\.|[^'\\\n])*'/g,"''");
}

function reverseDependencies(list=files()) {
  const scripts=list.filter(f=>f.endsWith('.js') && (f.split('/')[0] in rank || f==='app.js'));
  const layer=f=>rank[f.split('/')[0]] ?? rank[f];
  const owner=new Map();
  for(const f of scripts) {
    for(const [,name] of strip(readFileSync(join(root,f),'utf8')).matchAll(/^(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      if(!owner.has(name)) owner.set(name,f);
    }
  }
  // 函数参数与解构出的名字是本文件自己的绑定，由调用方注入，不算依赖。
  const bound=text=>{
    const names=new Set();
    for(const [,list] of text.matchAll(/function\*?\s*[\w$]*\s*\(([^)]*)\)/g)) for(const [name] of list.matchAll(/[A-Za-z_$][\w$]*/g)) names.add(name);
    for(const [,list] of text.matchAll(/(?:const|let)\s*\{([^}]*)\}\s*=/g)) for(const [name] of list.matchAll(/[A-Za-z_$][\w$]*/g)) names.add(name);
    return names;
  };
  const found=[];
  for(const f of scripts) {
    const text=strip(readFileSync(join(root,f),'utf8')), own=bound(text);
    for(const [name,defined] of owner) {
      if(defined===f || layer(defined)<=layer(f) || own.has(name)) continue;
      if(new RegExp(`(?<![\\w$.])${name.replace(/\$/g,'\\$')}(?![\\w$])`).test(text)) found.push([f,defined,name]);
    }
  }
  return found;
}

if(require.main===module) {
  const long=longFiles(), reverse=reverseDependencies();
  for(const [f,n] of long) console.log(`超过 ${limit} 行：${f}（${n} 行）`);
  for(const [f,defined,name] of reverse) console.log(`反向依赖：${f} 引用了 ${defined} 的 ${name}`);
  process.exitCode=long.length || reverse.length ? 1 : 0;
}

module.exports={limit,files,longFiles,reverseDependencies};
