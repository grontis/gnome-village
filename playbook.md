# Gnome Village playbook

How to run, try out and show the prototype. Rules and reasons are in [technical-spec.md](technical-spec.md); code and content editing are in the [prototype README](prototype/README.md).

## Every time

- [ ] Start it:
  ```sh
  cd prototype
  npm run dev
  ```
- [ ] Open the address it prints, usually `http://localhost:5173`, in Chrome, with sound on.
- [ ] Check the port is the usual one. Data is saved per address, so on another port your sessions seem to be gone.
- [ ] Use one tab. A second one says "Gnome Village is already open".
- [ ] If Start offers an unfinished session, choose **Continue** or **Stop this session** first.
- [ ] If Start says settings have been changed, decide whether you want that. If not: Settings > **Reset to defaults**.
- [ ] Sample data only. Never enter anything about a real student.

## Once, before showing anyone

- [ ] **Listen to all 26 letters:** Settings > "Check the voice", at the bottom. Do this on the computer you will demo on, because voices differ.
- [ ] Respell any that sound wrong: the `spoken` field in `prototype/content/skills/letter-recognition-uppercase.json`.
- [ ] Do the full walkthrough below.
- [ ] Open both CSV files in Excel. This has not been checked yet.

## What to pick on Start

| Session type | Use it for | Hints and retries | Counts toward the goal |
| --- | --- | --- | --- |
| Baseline | What the student knows before any practice | No | No |
| Play | Practice, and the only one with the gnome village | Yes | No |
| Probe | Measuring progress | No | Yes |

The intended order for a student is **baseline once, then play often, with a probe now and then**.

| Student | What is different |
| --- | --- |
| S-001 | The standard setup. Two goals: A B C D and E F M W |
| S-002 | Switch user. Two choices in play (letters and moves), reduced motion, and a **Next** button instead of moving on automatically. Choosing a move takes the place of Next |
| S-003 | No sound. The prompt is written, so probes never count toward the goal |

## Full walkthrough

Use S-001 and the goal A, B, C, D, with default settings.

### 1. Baseline

A baseline asks each letter 10 times, so this is 40 questions. For a quick look, first set "Times to ask each letter in the baseline" to 2 in Settings. It is marked as custom in the data, but it still counts after you reset the settings.

- [ ] Run a baseline and get a few wrong on purpose.
- [ ] Every answer gets the same "Thank you.", right or wrong. That is deliberate, so it never gives the answer away.

### 2. Play

- [ ] Answer one question wrong twice. The first time, the prompt repeats. The second time, the right letter is highlighted.
- [ ] The letter to find is shown as well as spoken. Baseline and probe only say it.
- [ ] Answer the rest, and watch the stars above the gnome. When the set is full, after questions 2, 5 and 8, the game says "Choose a move!"
- [ ] Choose a different move each time: light beam, wind gust, star shower. They look different but all push the fog creature back equally. There is no wrong one and no hurry.
- [ ] After the last move, the creature leaves and the house lights up. Wrong answers never set this back.
- [ ] Play a second session. **Lanterns cannot light in the first one:** each needs 3 right first tries, and 8 questions ask each of the 4 letters only twice.
- [ ] Press **Hear it again**. It is always allowed and does not count as a hint.
- [ ] Press Escape or **Pause**, then **Resume**. Switching tabs or locking the screen also pauses.

### 3. Interrupt it

- [ ] Reload the page in the middle of a session.
- [ ] Choose **Continue** on Start. It carries on with the same questions, and no answers are lost.

### 4. Probe

- [ ] Run three probes with at least 7 of 8 right. Sessions then shows "Goal met".
- [ ] Run a fourth with 2 or more wrong. The goal goes back to not met, because the passes must be the latest three in a row.

### 5. Data

- [ ] On Sessions, look at the graph under the goal: a hollow square for the baseline, dots for probes, a dashed line at 80%. Point at a marker for its details.
- [ ] **Void** that fourth probe. The goal is met again, and the probe leaves the graph. Voiding cannot be undone.
- [ ] Export `sessions.csv`, the one meant for IEP review. It has active minutes, without pauses.
- [ ] Export `trials.csv`. The question you got wrong twice has three rows with the same `presentation_index`.

### 6. Other ways to play

- [ ] Keyboard only: Tab to move, Enter or Space to choose, Escape to pause.
- [ ] One play session as S-002, and one as S-003.

## Experimenting with settings

- [ ] Change one thing at a time, press **Save**, then start a **new** session. A session already begun keeps its old settings.
- [ ] Remember that changes apply to every student and goal.
- [ ] Reset to defaults when finished.

| To see | Change |
| --- | --- |
| Lanterns light quickly, for a demo | Correct answers to light a lantern: 1 |
| A shorter baseline | Times to ask each letter in the baseline: 2 |
| Real recognition in play, not matching | The letter to find: Only say it |
| An easier game | Number of choices: 2 |
| A harder game | Pick letters that look alike, such as E, F, M, W |
| No help | Both hint settings: Off |
| A slower pace | Seconds before the next question: 3 or more |
| The gnome moving without being told | The gnome's moves: They happen by themselves |
| The activity without the theme | Game: Plain |

Some settings are only in files under `prototype/content/`:

| To change | Edit |
| --- | --- |
| The pass mark, or how many probes in a row | `mastery` in `goals/<goal>.json` |
| Extra taps being ignored for longer, for a student who taps repeatedly | `repeat_guard_ms` in `profiles/<student>.json` |
| Sound, motion, or a **Next** button for one student | `audio`, `display` or `feedback` in `profiles/<student>.json` |
| Moves that happen by themselves for one student | `"play": { "choose_move": false }` in `profiles/<student>.json` |
| The feedback words, and "Choose a move!" | `phrases.json` |

## Showing your friend

**Before**

- [ ] Export anything you want to keep, then Sessions > **Delete all data**. This also puts the lanterns out.
- [ ] Reset settings, or set lanterns to light after 1 so there is something to see.
- [ ] Play one session to check the sound.

**During**

- [ ] Let them play first, without explaining.
- [ ] Then show a probe, the graph on the Sessions screen and `sessions.csv`.
- [ ] Let them change a setting and play again.

**Ask**

- [ ] Does choosing the gnome's move add to the game, or is it one step too many for some students?
- [ ] Should the fog creature have a harmless turn of its own, such as yawning out a little fog?
- [ ] Is the sleepy fog creature right for the students?
- [ ] Is a 40-question baseline realistic? For A–M it would be 130.
- [ ] Should the letter be visible in play?
- [ ] Should lanterns light from practice, or only once a probe proves the letter?
- [ ] Should a student see whether they were right during a probe?
- [ ] Is hearing the prompt again during a probe fair, or is it help?
- [ ] Is 8 questions the right length for a probe?
- [ ] Does `sessions.csv` have what an IEP review needs?
- [ ] Which devices do the students use, and do any use switches or AAC?
- [ ] Are the goals "tap the B" or "what letter is this?" The game can only measure the first.

The rest are in the spec under [Questions for the teacher](technical-spec.md#questions-for-the-teacher).

## If something looks wrong

| What you see | Why |
| --- | --- |
| My sessions are gone | Different port or browser, or the browser's data was cleared |
| A finished probe did not count | Sessions says if a prompt was not spoken. Otherwise it was voided, stopped early, or asked different letters, a different number of choices or a different number of questions from the settings now in force |
| A baseline is missing from the graph | Sessions says if a prompt was not spoken, which is always so for S-003. Otherwise as above, except that a baseline's length does not matter |
| The session paused by itself | The tab was hidden or the screen was locked. This keeps time away out of the data |
| The prompt is written and not spoken | The student is S-003, or the browser has no voice of its own |
| A quick tap did nothing | Taps within 0.3 seconds of the last one, or of the choices opening, are ignored on purpose (0.6 for S-002) |
| A message names a content file and a field | There is a mistake in that JSON file |

## Do not read too much into it

- Two letters only: the questions always alternate, so a student could pass by taking turns. Use three or more for probes.
- It has not been tried on a tablet, a real touch screen or with a screen reader.
- How the voice sounds here says nothing about how it will sound on classroom devices.
- The data lives only in this browser. Export it if it matters.
