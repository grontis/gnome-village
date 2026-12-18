# Gnome Village

An accessible letter-recognition game for elementary students with significant support needs. This is prototype zero: it runs on one computer, in the browser, with no server.

**Sample data only.** Do not enter anything about a real student. The app has no field for a name, and student codes come from the bundled sample profiles.

- [technical-spec.md](../technical-spec.md) says what the prototype does and why. It is the source of truth.
- [technical-design.md](../technical-design.md) is the long-term design behind it.

## Run it

You need Node 24.

```sh
npm install
npm run dev
```

Then open the `localhost` address it prints. Answers and settings are saved in that browser, separately for each address and port.

To try the offline version, build it and open it once. After that it works with the network off:

```sh
npm run build
npm run preview
```

`npm run dev` has no offline support. After a new build, an open tab keeps its old version. Close every tab of the app, then open it again to get the new one.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app and reloads as you edit |
| `npm run build` | Lint, type check, production build into `dist/`, then the size check |
| `npm run preview` | Serves `dist/` |
| `npm test` | Unit and component tests |
| `npm run test:e2e` | Browser tests against a production build |
| `npm run check` | All of the above checks in one go |
| `npm run schemas` | Rewrites `schemas/` from `src/core/schema.ts` |
| `npm run icons` | Redraws the app icons from `public/icon.svg` |

The browser tests and `npm run icons` need Playwright's own browser. Install it once with `npx playwright install chromium`.

The browser tests also save a picture of every screen in `test-results/screens/`. To run them against the dev server instead of the build, set `E2E_SERVER=dev`. Only the offline test needs the build.

## Where things live

| Folder | Contents |
| --- | --- |
| `src/core` | The learning core: session rules, question lists, results. Pure TypeScript |
| `src/templates` | Activity templates: `pick-one`, and `pick-any` for choices with no wrong answer |
| `src/games` | `gnome-village`, and `plain`, which baseline and probe always use |
| `src/input` | Touch, mouse, keyboard and switch |
| `src/platform` | Event storage, speech, clock, CSV |
| `src/settings` | The settings panel |
| `src/app` | Screens, and the session controller that connects the layers |
| `content` | Skills, goals, sample students, phrases, defaults (JSON) |
| `themes` | Art, and the license list |
| `schemas` | Generated JSON Schema, the contract for a future backend. Do not edit by hand |

### How the layers depend on each other

`core` imports no other layer. `templates` uses `core`. `games` uses `templates`, and only types from `core`. `input` and `platform` use only types from `core`. `settings` and `app` may use everything.

Lint enforces this, including `import()` and `export … from`. The rules are in `eslint.config.js`, and `tests/unit/layers.test.ts` proves that they work. Lint also keeps clocks, timers, storage and `Math.random` out of `core`. They are passed in, which is why a session can be rebuilt exactly from its events.

## Change content

The files in `content/` are checked when the app starts. A mistake shows a message naming the file and field.

- **A goal:** add `content/goals/<goal_id>.json`, and list its ID under `goal_ids` in a profile. Give it a `form_seed` that no other goal of that student has. Otherwise the right answers are in the same places in both probes.
- **A sample student:** add `content/profiles/<student_code>.json`. The code must be `S-` and three digits.
- **Feedback words:** edit `content/phrases.json`.
- **How a letter is spoken:** edit its `spoken` field in `content/skills/letter-recognition-uppercase.json`. This is the whole prompt, such as `"Tap the letter A."` If a voice misreads a letter, respell it here. The Settings screen plays each letter's prompt so you can check it.
- **How a letter is asked for in writing:** students without sound read "Tap the letter A" instead, made from the letter's `label`. The words around it are in `src/templates/pick-one/view.ts`.

## Change settings

The Settings screen has the settings most worth trying. They are saved in the browser and apply to the next session. Sessions run with changed settings are marked `custom-` in the data.

Every setting also has a default in `content/defaults.json`. A goal or a profile can override the ones that concern it. The spec lists [each setting and its range](../technical-spec.md#settings-panel).

## Add a theme

1. Make a folder in `themes/` with the art and a `manifest.json` that maps asset names, such as `lantern.lit`, to files. Copy `themes/gnome-village/manifest.json` as a start, and take out the entries for art you have not drawn yet.
2. List every art file in `themes/LICENSES.md`. A test fails if one is missing.
3. Change the folder name passed to `loadTheme` in `src/app/session/theme.ts`. There is no theme setting yet.

A missing asset shows a labeled placeholder, so a theme can be built one piece at a time.

## Security policy and size limits

The production build tells the browser to allow requests to the app's own origin only. The policy is in `vite.config.ts`. It also blocks inline scripts and `eval`, so a new library that needs either will work in `npm run dev` and fail in the build.

The build fails if the JavaScript is over 150 KB compressed, or the whole app is over 5 MB.

## Known limits

- It is not hosted and has not been tested on tablets. A tablet opening this computer's address over plain HTTP will not work properly, because browsers need HTTPS for parts of the app.
- Voices differ between computers, and some have no voice of their own. The app then shows the letter instead, and those probes do not count toward the goal. Nor does a probe in which a spoken prompt could not be played.
- Every letter still needs checking by ear on the computer you will use.
- It runs in one tab at a time. A second tab says that the app is already open, and does not start.
- Data stays in one browser. Clearing the browser's data deletes it, so export the CSV files first.
