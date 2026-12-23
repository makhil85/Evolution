// A station can be left without awarding completion or starting its quiz.
export function addDeckExit(actions, leave) {
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'ls-btn ls-btn--ghost';
  back.textContent = '← Back to deck';
  back.addEventListener('click', leave);
  actions.style.flexWrap = 'wrap';
  // The bottom of a tall puzzle may be below the fold on a landscape phone.
  back.style.cssText = 'min-height:44px; margin-bottom:8px';
  const card = actions.parentElement;
  // Keep the fixed rows of the landscape physics games aligned on rotation.
  if (card.matches('.fg-card, [data-game^="drop-"]')) actions.prepend(back);
  else card.prepend(back);
}
