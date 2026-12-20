# Evolution | New laptop handoff

## Play the release

1. Install Node.js 22 or 24 from https://nodejs.org. Extract the entire Evolution.zip to a writable folder.
2. On Windows double-click PLAY EVOLUTION.bat. Keep its window open. Use http://127.0.0.1:18273/?unlock=all for chapter checks or http://127.0.0.1:18273/ for normal play. Close the previous launcher before starting a new build. PLAY.bat and play.command also support the original port 8173.
3. To see both new starting looks, visit http://127.0.0.1:18273/character.html?unlock=all and choose Girl or Boy, then Reset in the character editor. This changes the review tab. Leave normal saves alone.

Browser progress is tied to the computer, browser profile and address. This archive contains no player saves. Review mode starts with copied appearance and separate progress in the current tab. Keep the old laptop available if you need its saves.

## Continue development

Install Git and Node.js. For full history, open a terminal in a new projects folder and run

    git clone https://github.com/makhil85/Evolution.git
    cd Evolution
    git switch -c work/next-improvements
    npm ci
    npm test
    node scripts/test-character-fit.mjs
    npm run package
    npx vite --host 127.0.0.1

Open the local URL printed by Vite and append ?unlock=all. The development server updates as you edit. To check the packaged build, stop the old launcher, open dist and double-click PLAY EVOLUTION.bat. The portable archive is release/Evolution.zip.

For a source snapshot without Git history, extract Evolution-source.zip into a separate empty folder. Open that folder in your editor and start at npm ci above. If you want to push later, clone the repository first and make edits there. The packaged source snapshot comes from the committed release. A build from an extracted folder without Git can still play and build locally.

## Where to resume

Read CHAPTER_DELTA.md first, then README.md, AGENT_HANDOFF.md and HANDOFF.md for architecture and earlier decisions. Older notes predate the sound effects, character work and review-mode changes. The last gameplay commit before packaging was 1dec2c3. Keep future work on a branch and review changes locally before another publication. Pushing main deploys Pages. A new v-prefixed release tag builds the downloadable game.

The shared characters live in src/character/girl.js, rig.js and clips.js. The character builder is in src/character/main.js. Ground chapters use src/game/avatar.js. Space uses src/space/ship.js, cabin.js and surface/walker.js. Keep the shared rig, camera behavior, collision sizes, save keys, both question levels and all three play modes intact. Use Terra for delegated work when available, one task at a time. Update CHAPTER_DELTA.md each round.

## Next work in priority order

1. Establish a hardware baseline on the new laptop before changing graphics. Record browser, GPU, resolution, FPS and longest frame stalls for the same 60 seconds of walking, Earth flight and Saturn shooting. Capture actual game screenshots of both heroes from front, side and back. Check the helmet, hair crown, hands, knees, feet, straps and shadows in motion. The current models still need more natural hair, fabric folds, fingers and facial depth.
2. Review Chapters 1 through 4 first. Rate navigation, controls, visuals, learning and pacing from 1 to 5 for each chapter. Fix the lowest score first and record before and after evidence. Keep Level 4 engaging for a fifth grader. Preserve optional action sounds and avoid spoken quiz prompts.
3. Test Chapter 4 with idle flight, repeated turns, sustained thrust and rapid Space taps. Record time to each question and to floating. Confirm full Earth framing, no skipped or duplicate prompts, correct braking guidance and no forced multiple-orbit wait. Verify movement resumes after Continue.
4. Then address remaining Chapter 5 through 7 issues and run all seven chapters from a fresh normal profile without jumps. Earlier automated checks used some assisted placement and do not substitute for this run.

## Release checklist

- [ ] Check the unlocked launcher and a separate normal profile. Switch Level 1 and Level 4, reload, retry, and verify normal progress is unaffected by review mode.
- [ ] Chapter 1 — walk, mine, bump, solve cart and number puzzles, build and resume.
- [ ] Chapter 2 — test tower totals, bridge access, interrupted workshop holds and construction recovery.
- [ ] Chapter 3 — check worker occlusion, fuel tank, rocket build saves and launch.
- [ ] Chapter 4 — check the timing cases above, orbit counter, cabin float, Moon sample and liftoff.
- [ ] Chapter 5 — keep Saturn visible while steering and firing. Check ice versus rock contrast, blank frames, retry and physical touch controls.
- [ ] Chapter 6 — check fuel grading, narrow-screen design controls, crew movement, camera and transitions.
- [ ] Chapter 7 — check atom placement, zero-gravity steering, lens aiming, interrupted input, jump, finale and result links.
- [ ] Check mute, reduced motion, keyboard focus, physical touchscreen and resize. Record unresolved issues in the delta.
- [ ] Run the tests and package commands above. Extract the ZIP separately, start its launcher and verify every chapter loads. Do not commit node_modules, dist, release, private data or browser profiles.
