import assert from 'node:assert/strict';
import { DESIGN_STEPS } from '../src/space/ch5/designBoard.js';
import { checkAnswer, QUESTIONS } from '../src/game/questions.js';
import { SPACE_QUESTIONS, level1Bank } from '../src/space/questions.space.js';
import { ch5Bank } from '../src/space/ch5/questions.ch5.js';

globalThis.localStorage = { getItem: () => JSON.stringify({ difficulty: 1 }) };
const { QUESTIONS: easy } = await import('../src/game/questions.js?difficulty=1');
delete globalThis.localStorage;
assert.equal(easy.rocket_scale.answers[0], '5');

let count = 0;
for (const bank of [QUESTIONS, easy, SPACE_QUESTIONS, level1Bank(), ch5Bank(4), ch5Bank(1)]) {
  for (const q of Object.values(bank)) {
    count++;
    if (q.type === 'choice') {
      q.choices.forEach((choice, i) => {
        for (const input of [choice, choice.text, i]) {
          assert.equal(checkAnswer(q, input), !!choice.correct, q.id + ' ' + choice.text);
        }
      });
    } else {
      for (const a of q.answers) assert.ok(checkAnswer(q, a), q.id + ' ' + a);
    }
  }
}
function grade(q, expected, values) {
  for (const value of values) assert.equal(checkAnswer(q, value), expected, q.id + ' ' + value);
}
const fuel = DESIGN_STEPS.find(q => q.type === 'text');
grade(fuel, false, ['1,0', '-10', '10 kg', '', '10.1']);
grade(fuel, true, ['10', '10 t', '10.0', '10 tonnes']);
grade(SPACE_QUESTIONS.moon_jump, true, ['1.80 m', '0180.00 CM! ']);
grade(SPACE_QUESTIONS.moon_jump, false, ['1.80 cm', '180 m', '1.8', '180 cm 1.8 m']);
grade(QUESTIONS.rocket_scale, true, ['1,500.00 cm', '1500.0', 'fifteen hundred']);
grade(QUESTIONS.rocket_scale, false, ['−1500', '-1500 cm', '1-500', '1500.00000000000001', '15,00']);
grade(easy.rocket_scale, true, ['05.0 rockets', '5.00', 'five']);
grade(easy.rocket_scale, false, ['-5', '−5 rockets', '5 cm']);
grade(QUESTIONS.cadet_oath, true, [0, '0']);
grade(QUESTIONS.cadet_oath, false, [' ', '-0', '0e4', '0x0']);
console.log('Answer grading passed for ' + count + ' questions across both levels.');
