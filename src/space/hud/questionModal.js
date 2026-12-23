import { answerPad } from '../../game/answerPad.js';
// The question modal: `hud.askQuestion(question) -> Promise<{correct, attempts}>`.
//
// Deliberately the SAME question schema as Chapter 3's src/game/questions.js
// (id, type: 'choice'|'text', title, prompt, choices:[{text,correct}] or
// answers:[...], hint, visual:{rows}, reward), so this chapter's question
// bank (questions.space.js, another agent's file) and Chapter 3's are
// interchangeable data. Use the same pure grader as the question bank.
import { showFlightSketch, tracePattern } from './flightSketch.js';
import { checkAnswer } from '../../game/questions.js';
import { el } from './domUtil.js';
import { skipButton } from '../../play/grownUp.js';
import { CHAPTER } from '../chapter.js';

/** Stable per-question shuffle seed, so a reopened question keeps its order. */
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < String(str).length; i += 1) {
    h ^= String(str).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle(list, seed) {
  const out = list.slice();
  let state = seed || 1;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state ^= state << 13; state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5; state >>>= 0;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function renderVisual(container, visual) {
  container.textContent = '';
  const rows = visual && Array.isArray(visual.rows) ? visual.rows : [];
  if (!rows.length) { container.hidden = true; return; }
  for (const row of rows) {
    const line = el('div', 'sp-visual__row');
    if (row && row.label) line.appendChild(el('span', 'sp-visual__label', row.label));
    for (const tile of (row && Array.isArray(row.tiles) ? row.tiles : [])) {
      line.appendChild(el('span', 'sp-tile', String(tile)));
    }
    container.appendChild(line);
    if (row && row.arrow) container.appendChild(el('div', 'sp-visual__arrow', '↓'));
  }
  container.hidden = false;
}

/**
 * @param {ReturnType<typeof import('./modalHost.js').createModalHost>} host
 */
/** Tries per question (lead rule, all chapters). */
export const MAX_TRIES = 2;

export function createQuestionModal(host, onGrade = () => {}) {
  /**
   * @param {object} question
   * @returns {Promise<{correct: boolean, attempts: number}>}
   */
  const savedTries = new Map();
  function askQuestion(question) {
    return new Promise((resolve) => {
      if (!question || typeof question !== 'object') {
        resolve({ correct: false, attempts: 0 });
        return;
      }
      let attempts = savedTries.get(question.id) || 0;
      let answered = false;
      let cardFinish = () => {};

      const card = host.open((root) => {
        // The first answer and Continue receive focus automatically. A fresh
        // flight tap must not activate either button. Keep Enter and text entry.
        if (CHAPTER === 4) {
          const blockFlightSpace = (e) => {
            if (e.code !== 'Space' || !(e.target === continueBtn || e.target.matches?.('.sp-choice'))) return;
            e.preventDefault();
            e.stopPropagation();
          };
          root.addEventListener('keydown', blockFlightSpace, true);
          root.addEventListener('keyup', blockFlightSpace, true);
        }
        // Held movement keys must not leak into the next field.
        root.addEventListener('keydown', (e) => {
          if (e.repeat && ['Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
            'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyE', 'KeyQ', 'KeyZ', 'KeyX'].includes(e.code)) {
            e.preventDefault(); e.stopPropagation();
          }
        }, true);
        root.appendChild(el('div', 'sp-modal__eyebrow', [question.subject, question.difficulty].filter(Boolean).join(' · ') || 'Question'));
        root.appendChild(el('h3', 'sp-modal__title', question.title || 'Question'));
        root.appendChild(el('p', 'sp-modal__body', question.prompt || ''));

        showFlightSketch(root, question);
        const visual = el('div', 'sp-visual');
        renderVisual(visual, question.visual);
        root.appendChild(visual);
        tracePattern(visual, question);

        const choicesWrap = el('div', 'sp-choices');
        const answerRow = el('div', 'sp-answer');
        const input = el('input', 'sp-answer__input');
        input.type = 'text';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.placeholder = 'Type your answer';
        const submit = el('button', 'sp-btn', 'Submit');
        submit.type = 'button';
        answerRow.append(input, submit);

        const feedback = el('div', 'sp-feedback');
        feedback.hidden = true;
        feedback.setAttribute('role', 'status');
        feedback.setAttribute('aria-live', 'assertive');

        const actions = el('div', 'sp-modal__actions');
        // Only beats with a later retry point can be left unanswered.
        const continueBtn = el('button', 'sp-btn', 'Continue');
        continueBtn.type = 'button';
        continueBtn.hidden = true;
        // Unlock mode only: a grown-up can skip (it answers right and moves on).
        const skip = skipButton(() => {
          if (answered || failed) return;
          const right = (question.choices || []).find((c) => c && typeof c === 'object' && c.correct);
          attempts = 0;
          grade(right || String((question.answers || [])[0] ?? ''), null);
          if (answered) finish();
        }, 'sp-btn');
        const later = el('button', 'sp-btn', 'Back to game');
        later.type = 'button';
        if (question.allowLater) {
          later.addEventListener('click', () => { if (!failed && !answered) finish(); });
          actions.append(later);
        }
        if (skip) actions.append(skip);
        actions.append(continueBtn);
        let failed = false;

        const isChoice = question.type === 'choice' && Array.isArray(question.choices) && question.choices.length > 0;
        if (isChoice) {
          const ordered = seededShuffle(question.choices, hashSeed(question.id || question.title || 'q'));
          for (const choice of ordered) {
            const text = choice && typeof choice === 'object' ? String(choice.text ?? '') : String(choice ?? '');
            const btn = el('button', 'sp-choice', text);
            // An answer drawn only in shapes (a "what comes next" pattern) is
            // shown big and spaced, like the tiles it is compared with.
            if (/^[\s□●◆▲▶▼◀·★○■]+$/.test(text)) btn.classList.add('is-symbols');
            btn.type = 'button';
            btn.addEventListener('click', () => grade(choice, btn));
            choicesWrap.appendChild(btn);
          }
          root.appendChild(choicesWrap);
        } else {
          root.appendChild(answerRow);
          answerPad(answerRow, input, question);
        }
        root.appendChild(feedback);
        root.appendChild(actions);

        function showFeedback(text, kind) {
          feedback.className = `sp-feedback is-${kind}`;
          feedback.textContent = text;
          feedback.hidden = false;
        }

        function grade(graded, sourceButton) {
          if (answered || failed) return;
          const ok = checkAnswer(question, graded);
          onGrade(ok);
          if (ok) later.hidden = true;
          if (!ok) {
            attempts += 1;
            if (sourceButton) {
              sourceButton.classList.add('is-wrong');
              sourceButton.classList.remove('is-shake');
              void sourceButton.offsetWidth;
              sourceButton.classList.add('is-shake');
            } else {
              input.select();
            }
            if (attempts >= MAX_TRIES) {
              // Out of tries: show the answer; this part of the voyage starts again.
              failed = true;
              later.hidden = true;
              if (skip) skip.hidden = true;
              choicesWrap.classList.add('is-done');
              input.disabled = true;
              submit.disabled = true;
              const right = (question.choices || []).find((c) => c && c.correct)?.text || (question.answers || [])[0] || '';
              const why = String(question.success || '').replace(/^(Correct|Right|Yes|Great|Exactly)[!.:,]*\s*/i, '');
              showFeedback(`That was your second try. ${right ? `The answer was: ${right.replace(/[.!?]+$/, '')}. ` : ''}${why} This part of the voyage starts again. You can do it!`.replace(/\s+/g, ' ').trim(), 'warn');
              continueBtn.textContent = 'Start this part again';
              continueBtn.hidden = false;
              try { continueBtn.focus(); } catch { /* detached */ }
              return;
            }
            // Lead 2026-10-09: no hints for the child, at any Level.
            showFeedback('Not quite. One more try!', 'warn');
            return;
          }
          answered = true;
          if (skip) skip.hidden = true;
          attempts += 1; // the winning attempt counts too, so attempts >= 1 always
          if (sourceButton) sourceButton.classList.add('is-right');
          choicesWrap.classList.add('is-done');
          input.disabled = true;
          submit.disabled = true;
          root.querySelector('.number-pad')?.remove();
          showFeedback(question.success || 'Correct!', 'good');
          continueBtn.hidden = false;
          try { continueBtn.focus(); } catch { /* detached */ }
        }

        submit.addEventListener('click', () => {
          const given = input.value.trim();
          if (!given) { showFeedback('Type your answer in the box, then press Submit.', 'warn'); return; }
          grade(given, null);
        });
        input.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') { e.preventDefault(); submit.click(); }
        });
        input.addEventListener('keyup', (e) => e.stopPropagation());

        function finish() {
          if (question.allowLater && !answered && !failed) savedTries.set(question.id, attempts);
          else savedTries.delete(question.id);
          host.close();
          resolve({ correct: answered, failed, attempts: Math.max(attempts, answered ? 1 : 0) });
        }
        continueBtn.addEventListener('click', finish);
        // Escape only works once there's a result (it can't skip a question).
        cardFinish = () => { if (answered || failed) finish(); };

        const first = isChoice ? choicesWrap.querySelector('button') : input;
        if (first) setTimeout(() => { try { first.focus(); } catch { /* detached */ } }, 0);
      }, {
        onEscape: () => cardFinish(),
      });

      void card;
    });
  }

  return { askQuestion };
}
