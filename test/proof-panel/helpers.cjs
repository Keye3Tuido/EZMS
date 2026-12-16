// 本目录各测试文件共用的常量、棋局样例与辅助函数。
const {focusBoardCell} = require('../../features/marking/view');
const engine = require('../../engine/index');
const format = require('../../board/region-format');
const makeProofRenderer = require('../../features/proof/formula-view');
const {buildProofChain}=require('../../features/proof/chain');
const makeGameRequests = require('../../worker/game-requests');
const makeGameModel = require('../../board/position-model');
const seeds = require('../../features/seed/codec')(engine.adj);
const makeProofController=require('../../features/proof/controller');
const makeReasonView=require('../../features/proof/panel-view');
const makeVerificationController=require('../../features/proof/verification');
const makeProofHoverView=require('../../features/proof/hover-view');
const makeRoundController=require('../../features/game/controller');

class Node {
  constructor() {
    this.parts=[];
    this.dataset={};
    this.classes=new Set();
    this.classList={add:name=>this.classes.add(name),contains:name=>this.classes.has(name)};
  }
  set className(name) {this.classes=new Set(name.split(' '));}
  set textContent(text) {this.parts=[text];}
  get textContent() {return this.parts.map(part=>part instanceof Node?part.textContent:part).join('');}
  get children() {return this.parts.filter(part=>part instanceof Node);}
  setAttribute() {}
  append(...parts) {
    for(const part of parts) if(part instanceof Node) part.parent=this;
    this.parts.push(...parts);
  }
  replaceChildren(...parts) {
    this.parts=[];
    this.append(...parts);
  }
  remove() {this.parent.parts=this.parent.parts.filter(part=>part!==this);}
  querySelectorAll(selector) {
    const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
    const elements=descendants(this);
    const scope=selector==='.proof-note [data-equation]'
      ? elements.filter(node=>node.classes.has('proof-note')).flatMap(descendants) : elements;
    return scope.filter(node=>node.dataset.equation);
  }
}
// Use the same renderer interface as the browser, with a minimal DOM and board focus adapter.
function renderSteps(game,move,proofTargets,proofRows,buttons=[],style) {
  const {w,h}=game.board;
  if(!game.board.ns) game={...game,board:{...game.board,ns:engine.adj(w,h)}};
  return makeProofRenderer({
    element(tag,className,text) {
      const node=new Node();
      node.className=className;
      if(text!==undefined) node.textContent=text;
      return node;
    },
    format,equivalentGroups:engine.equivalentGroups,proofTargets,proofRows,
    focusBoardCell:target=>focusBoardCell(game,buttons,target),
    scrollToTotal() {}
  }).steps(game,move,new Map(),style==='chain' && move.shortest?buildProofChain(move.shortest.rows,move.shortest.conclusions):undefined);
}

function render(seed, confirmed=[], target) {
  const game=seeds.decode(seed), {board,visible,flags}=game;
  const {move}=engine.hint(board,visible,new Set(),new Set(flags),{opening:true,confirmed,target});
  return {move,rows:renderMove(game,move,confirmed)};
}

function renderMove(game,move,confirmed=[],style) {
  const {board}=game;
  const proofTargets=new WeakMap(), proofRows=new WeakMap();
  const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
  const rows=renderSteps({...game,manual:{marked:new Map(confirmed)}},move,proofTargets,proofRows,[],style).children.map(row=>({
    formula:row.children[1].textContent,
    chain:row.children[1].children.filter(node=>node.classes.has('formula-chain-row'))
      .map(node=>node.children.map(part=>part.textContent)),
    note:row.children[2]?.textContent??'',
    noteTargets:row.children[2]?descendants(row.children[2]).filter(node=>proofTargets.has(node)).map(node=>({
      label:node.textContent,cells:[...proofTargets.get(node).cells].sort((a,b)=>a-b)
    })):[],
    clueEquation:row.children[1].classes.has('clue-equation'),
    clueCircles:row.children.slice(1).map(part=>part.children.flatMap(button=>
      button.children.filter(child=>child.classes.has('clue-coordinate')).map(child=>({
        coordinate:child.textContent,
        preview:[...proofTargets.get(button).cells].sort((a,b)=>a-b)
      })))),
    refs:row.querySelectorAll('.proof-note [data-equation]').map(ref=>Number(ref.textContent)),
    previewCells:[...(proofRows.get(row)?.cells??[])].sort((a,b)=>a-b),
    signedAreas:proofRows.has(row)?[...proofRows.get(row).areas.slice(1,3)].map(area=>[...area].sort((a,b)=>a-b)):undefined,
    weights:proofRows.get(row)?.weights?[...proofRows.get(row).weights].map(([v,c])=>[v,c]).sort(([a],[b])=>a-b):undefined,
    totalTargets:descendants(row.children[1]).filter(node=>proofTargets.get(node)?.total).map(node=>node.textContent),
    formulaTargets:descendants(row.children[1]).filter(node=>proofTargets.has(node)).map(node=>({
        label:node.textContent,cells:[...proofTargets.get(node).cells].sort((a,b)=>a-b)
      })),
    safe:row.classes.has('conclusion-safe'), mine:row.classes.has('conclusion-mine')
  }));
  return rows;
}

function controllerTestElements() {
  const elements=new Map();
  const make=()=>({
    hidden:false,dataset:{},textContent:'',classes:new Set(),
    attributes:new Map(),children:[],contains:()=>false,focus(){},
    addEventListener(){},setAttribute(name,value){this.attributes.set(name,value);},
    append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},
  });
  const $=id=>{
    if(!elements.has(id)) elements.set(id,make());
    return elements.get(id);
  };
  for(const id of ['reasonLayout','proofPane','proof','viewport','totalMines']) {
    const node=$(id);
    node.classList={contains:name=>node.classes.has(name),toggle(name,active){
      if(active) node.classes.add(name); else node.classes.delete(name);
    }};
  }
  $('proof').closest=()=>({parentElement:$('reasonLayout'),querySelector:()=>$('reasonContent')});
  $('reasonStatus').querySelector=$('proofPane').querySelector=()=>$('collapseReason');
  $('viewport').querySelector=()=>$('header');
  $('proofContent').querySelector=selector=>$('proofContent').children.find(node=>selector==='.proof-pending' && node.classes?.has('proof-pending'));
  for(const name of ['focus','hint','solve']) $(name).querySelector=selector=>$(`${name}${selector}`);
  return {$,document:{addEventListener(){},querySelectorAll:()=>[$('collapseReason')]},
    element(_tag,name,text){const node=make();node.classes=new Set(name.split(' '));node.textContent=text;return node;}};
}

function roundHarness({$,game,gameRequests,proof,makeManualBatch,showMarks,coord,onEvent}) {
  return makeRoundController({$,engine,gameModel:makeGameModel({engine,seeds}),makeManualBatch,
    gameRequests,getGame:()=>game,isEditing:()=>false,ready:()=>true,generation:{searching:false},proof,
    feedback:{handoff(){},sound(){},tile(){},clearRejection(){}},boardView:{buttons:[]},boardOverlays:{},
    controls(){},render(){},say(){},dismissSearchResult(){},scheduleVerification:showMarks??(()=>{}),
    discardOpenedMarks(){},coord,onEvent});
}

function proofHarness(ui,{game,gameRequests,next,stageStep,findMinimumProof=async()=>null,verification,events=[],reasonView,previewNext=next}) {
  verification??={...makeVerificationController({makeWorkerCode:()=>''}),findMinimumProof,rememberQuickProof(){}};
  return makeProofController({...ui,viewport:ui.$('viewport'),
    reasonView:{showVerification(){},display(_game,result,weak){events.push(['display',result.status,weak]);},...reasonView},
    proofTargets:new WeakMap(),proofRows:new WeakMap(),boardView:{buttons:[]},boardOverlays:{paintProofAreas(){}},
    getGame:()=>game,isEditing:()=>false,isAuto:()=>false,getRun:()=>0,
    getSelectionPreview:()=>null,getDefaultSelection:()=>null,ready:()=>true,gameRequests,
    shortestRequests:{cancel:gameRequests.cancel,ask:async()=>null},verification,next,previewNext,stageStep,
    controls(){},render(){},dismissSearchResult(){},clearSelection(){},compactReason:{matches:false},
    makeLayout:()=>({syncProofLayout(){},observe(){}}),makeHoverView:makeProofHoverView});
}

module.exports={focusBoardCell,engine,format,makeProofRenderer,buildProofChain,makeGameRequests,makeGameModel,seeds,makeProofController,makeReasonView,makeVerificationController,makeProofHoverView,makeRoundController,Node,renderSteps,render,renderMove,controllerTestElements,roundHarness,proofHarness};
