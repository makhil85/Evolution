# Evolution chapter changes

The following entries describe development before the laptop handoff. Local paths and logs in older entries refer to the original machine. See START_HERE.md for current setup, remaining work and release checks.

## Running delta e1a8720 → 1dec2c3

1. Chapter 1: camera gesture ownership and lesson readability.
2. Chapter 2: chapter unlock protection and bridge and workshop recovery checks.
3. Chapter 3: worker visibility, rocket construction recovery checks and answer grading.
4. Chapter 4: early-Earth intro question pacing and held-flight input safety.
5. Chapter 5: Saturn ring rendering, aiming and practice/retry coverage.
6. Chapter 6: design-card layout, fuel-answer grading and interruption-safe workshop controls.
7. Chapter 7 – Separate review progress. In Atom Kitchen, Enter and Space place atoms in jars, each move restores keyboard focus, and the last placement focuses Done. Drags track the initiating pointer and clear on cancellation. The float and lens activities also accept keyboard aiming.

The Chapter 4 continuation keeps the early Earth tutorial in automatic orbit through the sunrise question, while preserving turning, autopilot, and later propulsion.

Chapter 6 reload verified in disposable Chrome at Level 4 Easy. The built-in Rock Hunt solver selected Rock B. The game saved c6_engine and reopened the Mine the rock workshop after a reload. Mid-station recovery was outside this check. Evidence is in evidence/chapter6-workshop-reload.png.

Chapter 7 verification at cdcf8bc covered 172 automated checks and a Chrome water lab session through the Pairs of water question. See the later continuous run below.

## December 18 • 46b5f67

Chapter 7 now supports keyboard aiming in the zero-gravity room and the lens puzzle. Move with arrows and use Enter or Space. Keys 1 and 2 select throwing tools. Both games retain pointer input. Chrome checks covered three Hard throws, loss and retry in the lens puzzle, and a keyboard and touch win. Shared lesson cards ignore repeated pause, advance and answer keys. Chapter 4 opening objectives fit both reading limits. The Chapter 6 drill releases on lost focus and keeps running when unrelated keys are released. Four ring presses are required. Chapters 4–7 keep elapsed time and other statistics when marking completion.

A continuous Grade 4 Easy Chrome run reached Tau Ceti with all 15 mission questions, the completion flag and the unlock intact on reload. No chapter jumps. The run used station positioning and activation helpers, skipped films, auto-completed lesson cards, used the float bot and took target coordinates from the lens helper. Both drop activities and the four lab tasks used their on-screen controls. The reload exposed elapsed time dropping from three minutes to one. After the save fix a separate end-state fixture kept 186 seconds and 234 water through reload. Physical touch and an unaided full playthrough remain open.

Full npm test and npm run package passed. Both local launchers verified, including all seven pages, their direct assets and eight Saturn shots. See evidence/ch7-final.txt, ch7-final-end.png, ch7-time-fixed.png, lens-aim.png, ch7-float-aim.png and full-suite-final-dec18.log. Local commits c1ec534, fb15040 and 46b5f67.

## December 18 • ec6abde

Chapter 4 now leads directly to 5, Chapter 5 to 6 and Chapter 6 to 7 from results. Chapter 7 keeps credits and a clearly labeled Close results action. Results also offer a return to chapters. Chrome end-state fixtures checked these links, review mode, and Chapter 6 at 390 × 740. Evidence includes result-4.png through result-7.png. The affected reading, HUD, flight, route, voyage and review storage checks passed, as did packaging and both launchers. The local preview loaded all seven chapter pages and their linked assets. Saturn practice registered eight shots.

## December 18 • 9a6375b

Chapters 1–3 now respect the focused Keep exploring button when Enter is pressed. Holding Enter no longer advances from the results card. Chapter films in the village and space ignore repeated skip keys. A fresh press still skips after the opening delay. The automated film tests cover held input. In a Chrome Chapter 2 results fixture, holding Enter kept the card open, Tab and Enter chose Stay, and a new Enter on Next followed the link.

Chapter 7 also passed a continuous Grade 1 Easy assisted Chrome run at ec6abde. The same helpers as Grade 4 were used. The two-click bone exercise passed. The finale and reload both showed three minutes, 15 answered questions and the unlock. See evidence/ch7-grade1.txt and ch7-grade1-reload.png. The subsequent film changes were tested separately.

Full npm test passed (evidence/full-suite-story-dec18.log), all 1,754 objective and message checks passed again individually, and npm run package succeeded. The 9a6375b launchers passed the seven-page check and eight-shot Saturn practice test. No GitHub changes. Next verification priorities are physical touch, unassisted play and Saturn frame pacing on the target device.

## December 19 • 71777ee

- All chapters • Local commit 59b96f8 gives both scientists longer legs, raised knees, a shorter coat, smoother cheeks, larger highlighted eyes, a smile and matching science badges. The height map keeps shoes, neck and full height fixed. The rig and floor poses use the new joint positions. No changes to character movement rules or collisions. See evidence/spark-girl-face.png and spark-boy-back.png for Chapter 1. Software-rendered Chrome verified movement only. It was slow (about 1.5–2 FPS) and logged an unidentified 404 on each Chapter 1 page. Hardware performance and physical touch remain unverified.
- Chapter 4 • Commit 71777ee shows the full Earth with a larger display rocket and compact phone layout. The first three questions have 8–10 seconds of active practice each. Removed the two-lap requirement and duplicate post-answer messages that froze practice. Optional exercises allow two small real thrust pulses per step. Pointing opposite travel and firing slows the ship. Speed displays tenths. Later flight bonus questions have a seven-second minimum gap and newly deferred cards wait until another step. Keep monitoring timing from satellite through Europa, including later manual flight waits.
- Sound • Chapters 1–7 share a saved sound switch. Spaceflight adds engine starts, answer chimes and Saturn shots, impacts and ice pickups. Local Web Audio synthesis. Background music and narration remain future work.
- Verification • Full tests and package passed. Chrome measured 8.5, 10.0 and 8.0 seconds in practice before the opening questions, excluding films, reading and pauses. Reached satellite. Brake check used a preset opposite heading and real Space input, reducing speed from 17.08 to 16.78. Checked engine and grading playback events and mute on reload. Muted Saturn shots rose from 8 to 13 with no new notes. See evidence/earth-wide-sound.png, earth-phone.png and full-suite-pilot-dec19.log. No subjective listening test.
- Local only • An older preview occupied 18273 and was left running. PLAY NEW PREVIEW.bat on 18275 loaded the launcher, character page and all seven chapter pages with assets. Separate saves. PLAY EVOLUTION.bat points at the same new build on 18273 for existing saves once the old window closes. PLAY SATURN.bat verified on 18274. No GitHub activity.

## December 19 • bc512a9 • Chapters 1–4 local review

The existing PLAY EVOLUTION.bat points to bc512a9. The running 18273 preview was updated after preserving Local Builds/9a6375b-original. Refresh /?unlock=all to check features in the separate review session. No GitHub changes.

Provisional critic ratings are my design judgments from Chrome checks and screenshots, not child playtest results. Criteria include controls, visual clarity, learning support and pacing. Chapters 1–3 were sampled at the start.

- Chapter 1 • 7/10. Clear board and interaction prompts. Added clicks, gathering, tool impacts and contact feedback. The mission truncates and nearby signs compete with the board.
- Chapter 2 • 7/10. Shared tool and collision sounds. Fixed Jump overlapping goal notifications and verified Jump opens live. Improve the route to the first workshop and reduce labels behind trees.
- Chapter 3 • 7/10. Shared contact feedback outside scripted scenes. Movement works, but the distant hero and small mission text make the first destination hard to read.
- Chapter 4 • 8/10. Shorter satellite and Moon observation, active-time question spacing, held-key protection, shorter warnings. Five Level 4 diagrams for wings, floating, sunrises, Moon rotation and Mars time. Asteroid mining, Moon pickup and Europa drilling sounds. More questions still need visual support. Check pacing with a fifth grader.
- Shared across chapters. Sound switch, optional instrumental music off by default, no narration. Leave 5–7-specific work for later. Next shared art round should refine the anime-style character with believable hair, face, proportions and movement in every chapter.

Full npm test passed. Separate contact checks passed at 30/60/120 Hz. Final package built with a chunk size warning. Chrome verified active audio nodes and mute, control spacing at 900/1280, movement in 1–3, Moon question diagram, assisted Moon and Europa surface completion and earlier satellite and outer-planet checkpoints. No continuous unaided playthrough or child listening test. See evidence/critic-1234.json, critic-2-live.png, critic-4.png, walks-moon.json and full-suite-sfx-dec19.log.

## December 19 • ef2afc6 • Shared hero and first four chapters

PLAY EVOLUTION.bat and the running preview on port 18273 now serve ef2afc6. Refresh the existing /?unlock=all tab. Preserved the previous running files in Local Builds/bc512a9-running-backup. Local only.

- Shared across Chapters 1–7. Both heroes have swept locks, tapered side hair, adjusted head proportions, layered irises, softer eyebrows and smiles, improved sleeve fit, jacket lapels and hoodie cords. The backpack has a planet patch and zipper pull. The idle loop now shifts to both sides with less vertical movement. Saved appearances, collision dimensions, movement controls and the skeleton are unchanged.
- Chapter 1. The compact mission card now fits the opening puzzle choices. Verified the board prompt and movement in Chrome.
- Chapter 2. The bridge instruction uses the full card width and larger type. Movement and control spacing checked.
- Chapter 3. The opening route instruction uses the same larger layout, including during movement. Movement and control spacing checked.
- Chapter 4. Added a lifting sample box and a boot print for two Level 4 Moon questions, bringing the illustrated total to seven. No voice or extra dismissal. A longer assisted test completed all Moon questions and returned to liftoff after the first test reached its loop limit.
- Chapters 5–7. Shared character only. Verified each loaded the shared 18-bone pilot in Chrome. No full replay of those chapters.

Full npm test and packaging passed. Checked all 16 hero and hairstyle pairings for geometry, weights, height, grounding and idle loops. Final hoodie cord adjustment was followed by character checks, packaging and Chrome portraits. Contact audio passed despite a development socket warning. Flight timing passed 38/38. Compared live files with the packaged build. See evidence/comet-girl-front.png, comet-boy-front.png, comet-surface.png, comet-moonFootprints.png, critic-1234.json and anime-full-suite.log. Software WebGL testing does not measure hardware performance. Remaining visual work includes finer hand shapes and more natural facial movement.

## December 19 • 0dca5bc • Navigation and learning review

PLAY EVOLUTION.bat and the open preview on port 18273 now serve 0dca5bc. Refresh /?unlock=all. A backup of the running files is in Local Builds/ef2afc6-running-backup. Local only.

- Chapter 1 (prior critic rating 7/10). The gold beam and diamond fade near a board so the operator and the name remain visible. A faint pool of light stays at the base. Medium shows the target and distance on the mission card until the player is in reach.
- Chapter 2 (7/10). The first instruction names the two routes to unlocking the bridge. Road directions appear after unlocking, followed by the supply and workshop task. Medium names the nearest suggested station and shows its straight-line distance. The planned route can still change as the player moves. Some scenery still hides buildings.
- Chapter 3 (7/10). Start facing up the road, with a closer camera and the school distance on Medium. The destination sign gets priority even when its interaction point is offset. The label layout now accounts for audio controls, Jump and window resizing across the walking chapters. Easy retains the arrow. Hard gets no new destination display.
- Chapter 4 (8/10). Replay the seven existing diagrams and four new animated patterns covering solar power, satellite numbers, landing lights and Mars crater counts. Reduced motion keeps static clues. No voice, extra required steps or changes to grading. Landing-light answers now fit in two columns at laptop width.
- Evidence in evidence/route-1.png through route-3.png, route-dockingLights.png, review-sketches.json, route-check.json, route-final.log and route-build.log. Full regression suite and package passed. Chrome sampled unlocked starts, movement, mode spacing at 900 and 1280 widths, Chapter 3 follow movement and hiding guidance, and five question replays using assisted setup. All served game files verified. Ratings remain the previous design baseline pending a fresh child playtest. No continuous playthrough or hardware FPS measurement this round.

## December 19 • 32b0fbf • Expressions and Level 4 experiments

- Chapter 1 adds adjustable cart loads and reversible number crossing.
- Chapter 2 lets players adjust four water towers while preserving the pattern and checking the total.
- Chapter 3 adds a tank gauge. Open the valve for a minute at a time or refill to try again.
- Chapter 4 lets players fly four practice laps and track sunrises and elapsed time. Only player-triggered laps animate. Reset to retry.
- Chapters 1–3 use softer patches of grass in place of visible stripes. The camera, collisions and question grading are unchanged.
- Both custom heroes blink and smile during celebrations. The shared rig supports the character editor, ground, ship, cabin and space walks. Reduced motion suppresses face animation.

The full test suite passed. After removing automatic practice laps, the package and 16 hero and hairstyle checks passed. Local Chrome WebGL checks opened selected questions directly and verified controls, grading and movement after Continue. The Moon check used assisted positioning for the jump, rock, footprints and return to liftoff. These checks do not establish a full unaided run or hardware frame rate. See evidence/express-move.json, express-laps.json and express-walks-moon.json.

PLAY EVOLUTION.bat and the existing preview serve 32b0fbf. Verified served pages and game assets against the packaged files. Local only. Future delegated work uses Terra one task at a time.

## December 19 • 1dec2c3 • Both 3D explorers

- Character builder and all chapters use revised head proportions, sculpted noses, warmer eyes, layered hair and larger smiles. Both heroes keep the same height, joints, expressions and movement controls. The new defaults include a cobalt hoodie for the boy and an ice-blue jacket and golden stars for the girl. Saved choices take precedence. Use Reset in the unlocked character builder to try the selected hero’s starting look in review mode.
- Chapters 1–3 show the new cargo trousers, trainers, wrist gadgets, patches and backpack details during exploration. All three passed WebGL movement checks. Chapter 3 also passed follow-camera movement.
- Chapter 4 uses the shared character in flight, cabin and surface scenes. A Chrome WebGL test used assisted placement on the Moon, completed the three questions and returned to liftoff.
- Chapters 5–7 loaded their opening states with the updated pilot mesh, blink and joy targets, without page errors or context loss. No changes to mission logic, controls, collisions or cameras.
- The full regression suite passed. Final package, five crown checks per hairstyle and 16 character fit checks passed. Actual editor renders are in evidence/explorers-{boy,girl}-{full,portrait,back,blink}.png. See hero-route-2.png and hero-surface.png for gameplay. Simplified real-time hair and cloth remain visibly less detailed than the approved artwork. Hardware FPS and a continuous seven-chapter playthrough were not measured.
- Local commit only. PLAY EVOLUTION.bat and the running preview were updated, with served pages and game assets verified against the package.

## Laptop handoff

The portable build now includes a Windows launcher on port 18273, source snapshot for a committed release, setup instructions, this delta and a verification checklist. No changes to gameplay in this packaging step.
