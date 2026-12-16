# Evolution • December 16–22, 2026

The first release should let a child leave a chapter, come back, and trust the game to remember the right progress, accept the right answers and give them control again. Keep Levels 1 and 4 intact. Treat question difficulty and navigation assistance as separate settings.

## Tonight • five hours ending 9:35 AM Pacific

| Window | Work | Evidence to keep |
|---|---|---|
| 4:35–5:35 | Verify the Desktop build against the source, fix grading, reset omissions and cross-tab completion. | Source diff, failing examples, regression tests and build output |
| 5:35–6:35 | Check ordinary saves and adult review mode in separate disposable profiles. Interrupt construction and reload. | Before and after state, duplicate rewards and stuck objectives |
| 6:35–7:35 | Walk Chapters 1–3. Hold movement against walls, switch tabs, enter a lesson, release keys, return and retreat. | Exact location, input sequence and screenshot for each failure |
| 7:35–8:35 | Exercise Chapters 4–7. Switch between flight, walking, questions and menus. | Per-chapter results for keyboard and narrow layouts, including camera visibility |
| 8:35–9:35 | Retest fixes, run the full suite and production build, prepare local commits and PR description. | Commit IDs, remaining risks, screenshots and named untested routes |

These are time budgets. Record what actually ran. Use remaining time for incomplete checks before starting new features. Keep all changes local.

## Seven-day work plan

### Wednesday 16 • Establish the baseline and fix misleading answers

Keep the packaged game untouched. Use the GitHub source under Codex-Work/source. Compare the launcher, save keys and chapter files with the package. Review grading, science content, save recovery and controls independently. Reproduce every proposed defect before editing. A wrong answer must leave rewards unchanged. A correct retry earns exactly one reward. Confirm blank choices fail, negative signs survive and grouped numbers still work.

### Thursday 17 • Protect progress

Test a fresh game and an existing save on both levels. Reload before, during and after bridge, workshop and rocket construction. Check that previously completed chapters remain available. Switch difficulty in another tab and finish the first tab. Isolate adult review progress and ensure leaving review restores the original profile. Verify full reset against disposable saves only, retaining unrelated browser data. Test full and unavailable browser storage. Record any migration with a fixture from the previous version.

### Friday 18 • Ground controls and camera

Run the village, engineering and launch routes with keyboard and touch. Test straight and diagonal contact, doorway corners, bridge banks, fences and NPC interactions. Release input over a dialog, outside the window and during focus loss. Check retreat, stable camera, player visibility, nearby target selection and return from every film. Verify the same actions at normal and reduced frame rates. Keep existing camera modes.

### Saturday 19 • Space controls and recovery

Play flight school, land, relaunch, pass through the rings, enter the starship and return from its rooms. Review thrust release, steering, warp, camera transitions and the position of touch controls. Test failed approaches, restarts and checkpoints. Compare resumed fuel, objectives and inventory with the last earned state. Verify an exit from every overlay.

### Sunday 20 • Teaching and readability

Run the repository's reading and answer checks. Review all changed questions at both levels. Recalculate numeric answers from the prompt and review units, distractors, answer order and explanations. Check caption time with reduced motion, long names, keyboard focus and a narrow screen. Walk a wrong-answer and retry sequence per chapter. Log issues separately for reading difficulty, science accuracy and interface clarity.

### Monday 21 • End-to-end play and performance

Run one ordinary progression route without shortcuts. Use adult review mode only to supplement coverage. Check both levels in each chapter and compare against the original on the same device. Collect screenshots, load times and frame intervals at the same locations and resolution. Record browser, GPU, viewport, input and route. Investigate regressions before changing artwork. Document where physical touch testing remains necessary.

### Tuesday 22 • Release rehearsal and handoff

Run npm ci, npm test, npm run build and npm run package in a clean checkout. Start the packaged game from a fresh folder and check relative URLs, local saves and offline assets. Compare the diff to current upstream main. Resolve overlapping changes in source, rerun affected tests and prepare the PR with before/after evidence. Keep unresolved progress loss, incorrect grading and unavoidable movement traps out of a release candidate.

## Chapter acceptance checklist

| Chapter | Required play check | Recovery check |
|---|---|---|
| 1 Science Village | Name, build, collect, unlock the iron room, finish | Leave while collecting and return without duplicating items |
| 2 Forces and Machines | Cross the completed bridge and build the workshop | Reload mid-build without skipping completion or paying twice |
| 3 Ready for Lift-off | Navigate the bridge, solve, assemble and launch | Reload before launch and after completion |
| 4 Voyage to Europa | Learn thrust, transfer, land and leave | Retry a missed approach and regain steering |
| 5 Rings to a Star | Navigate the rings and complete a science interaction | Return from a question with no held thrust |
| 6 The Long Trip | Board the ship, use stations, plan a route | Resume the right room and quests at each difficulty |
| 7 Toward Tau Ceti | Complete onboard tasks and the final journey | Reload after the ending and confirm completion on the menu |

## GitHub integration

Base revision e1a8720 on makhil85/Evolution main. Work on codex/evolution-stability. Keep Claude's other branches intact. Keep fixes, tests and documentation reviewable by topic. Never commit generated dist, dependencies, real player profiles or local credentials. The current handoff is local commits plus PR text only. A future authorized merge should fetch main, compare drift, rerun checks, review the PR and verify the Pages workflow and live chapter links after merging. If a regression lands, revert the merge through a follow-up PR while retaining compatible save keys.

## Next phase after stabilization

1. Add independent effects and narration volume, mute and a user-initiated audio start. Check silent play and persistence.
2. Prototype optional read-aloud with replay, stop, captions and text fallback. Stop speech when leaving a card. Never read a hidden answer.
3. Pilot intermediate question levels in one chapter with equivalent rewards and independent saves. Check math, vocabulary and difficulty with reviewers before expansion.
4. Improve one real scene at a time. Compare before and after captures, frame times, visibility and collision alignment. Expand only after the pilot passes.
