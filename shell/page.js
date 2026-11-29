'use strict';

// Classic scripts supply local markup so the page also works when opened from disk.
function mountGamePage(document) {
  const features=[generationMarkup,editorMarkup,gameMarkup,selectionMarkup,proofMarkup,markingMarkup,seedMarkup];
  for(const sections of features) {
    for(const [id,html] of Object.entries(sections)) {
      const slot=document.getElementById(`slot-${id}`);
      slot.innerHTML=html;
      slot.replaceWith(slot.content);
    }
  }
}
