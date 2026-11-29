'use strict';

function makeToolDock({$,document,closeInk,stopSelecting,clearSelection,layoutRadial,positionProofWindow}) {
  function showReason(open,focus=false) {
    if(open) closeInk();
    setRadial('reason',open);
    if(focus) $('reasonMenu').focus({preventScroll:true});
  }

  function setRadial(name,open) {
    const flower=$(`${name}Flower`), launcher=$(`${name}Menu`);
    if(name==='selection') {
      if(open) {closeInk();showReason(false);}
      else stopSelecting();
    }
    if(name==='mark'&&open) {stopSelecting();showReason(false);}
    if(name==='reason'&&open) {clearSelection();closeInk();}
    if(open) for(const other of ['mark','selection','reason']) {
      if(other===name) continue;
      const otherFlower=$(`${other}Flower`),otherLauncher=$(`${other}Menu`);
      otherFlower.inert=true;otherFlower.classList.remove('expanded');
      otherLauncher.setAttribute('aria-expanded','false');otherLauncher.classList.remove('is-open');
    }
    if(open) layoutRadial(name);
    else if(flower.contains(document.activeElement)) launcher.focus({preventScroll:true});
    flower.inert=!open;
    flower.classList.toggle('expanded',open);
    launcher.setAttribute('aria-expanded',String(open));
    launcher.classList.toggle('is-open',open);
    if(name==='reason' || name==='mark') positionProofWindow();
  }

  return {showReason,setRadial};
}
