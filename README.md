# Drakey Showroom, the app

The iPhone app for [Drakey3DPrints' 3D showroom](https://print-showcase.drakey.co.uk): React Native, with Expo SDK 58, and Apple's RealityKit for the 3D. The app is for looking at a model in 3D where it
might stand - a desk, a shelf, your own room - at its real size, then buying it on Etsy.

© Drakey3DPrints. All rights reserved: the code is here to be read and built, not reused. The models aren't in this repo, and they're for
looking at in the app and on the site, not for printing or passing on.

- `src/app` - the screens. Four tabs, `(browse)`, `(saved)` (Collection: what you own, your wish list, designs in progress), `(live)`
  (the cameras on our printers) and `(search)`. Models open inside a tab so the tab bar stays. Over the tabs: `cut/[slug]` (how it's cut to print, with drawings from the site), `details/[slug]` (words, reviews and the
  real building), `photos/[slug]`, `view/[slug]` (your own room), `concept/[key]` (a private design), `about`.
- `src/app/(tabs)/(saved)/saved.tsx` - Collection: the models they own, standing in 3D (`my-shelf.tsx`) in the size and colour they have
  (`mine.tsx`), sets to finish (`goals.tsx`), and a wish list to send. It's all kept on the phone and goes in its backup.
- `src/components/together-screen.tsx` - several models side by side at one scale, or up to ten of their own in two rows. `src/lib/towers.ts` ranks the real buildings
  and picks what's worth standing next to what. The scale someone collects at is in `src/lib/prefs.tsx`.
- `src/components/design-screen.tsx`, `src/lib/designs.ts` - a private design (`/concept/<key>` on the site): comments pinned on the
  model, through the site's own `/api/comments`, and what's changed. Opens from its link pasted into Collection > My Designs,
  or `drakeyshowroom://concept/<key>`. It's read with the site's own code (`src/lib/app-feed.js`).
- `src/components/model-screen.tsx` - the model page: the 3D (`stage.tsx`) with Size, Colour, Place and Next to under it (`options.tsx`).
- Android has the same screens, and the app draws the 3D itself (`stage.android.tsx`, `modules/drakey-3d/android`). A phone that can't do that gets the website's own,
  in a web page that the app steers with a script (`site-view.tsx`, `src/lib/page.ts`), so the models stay locked there too. A private design is the website's page for it
  (`site-design.tsx`). It has no camera view, no Watch It Print and no picture sharing. Buttons in the top bar need a picture there
  (`src/lib/icons.android.ts`): one with only an Apple symbol isn't drawn.
- `modules/drakey-3d` - the 3D and AR on iPhone and iPad, with Apple's RealityKit (Swift). Needs iOS 18.
  `StageView.swift` is the view: lights, camera, touch, and where things stand, following the website's `src/viewer.js`.
  `PlaceFile.swift` reads the rooms and everyday objects. `ModelFile.swift` fetches the website's own model files, unlocks each with a key the site
  gives out, and `DrakeyMesh.cpp` decodes them and works out the shading.
- `scripts/places/export.py` - makes those rooms and objects from the website's (`src/rooms.js`, `src/props.js`). Run it again
  when they change.
- `scripts/site.mjs` - brings over what's shared with the website, which has a private repo of its own: the starting list of models
  (`assets/catalog.json`), the code that reads a model (`src/lib/app-feed.js`) and the page behind Drawings (`assets/drawings.json`, from
  `scripts/drawings/page.js`). Run `npm run site` with that repo beside this one, before a release or when any of those change.
- `scripts/also.mjs` - "People who bought this also bought": turns the shop's own order counts into a list for each model
  (`assets/also.json`, `npm run also`). Only pairs that two or more people bought, and only the order they come in, never the numbers.
- `src/components/explore.tsx` - the Explore tab: drawings, watch it print, measure, lines, take apart, how it's cut, the real one (Apple's 3D map)
  and instructions. Measuring and the rest are drawn by the native view (`StageView.swift`, "the closer looks").
- `src/lib/catalog.tsx` - the list of models. It starts from `assets/catalog.json`, then uses the site's `/app.json` if there is
  one. The names of the current 3D files come from the site's `/live.json`, so an updated model shows without an app update.
- `plugins/release.js` - build number, and Android signing from the environment.

`ios/` and `android/` are generated (`npx expo prebuild`) and not in git: change `app.json` or a plugin instead.

## Looks
Follow Apple's Human Interface Guidelines on iPhone and iPad: system colours (light and dark), SF Symbols, large titles,
the 3D first with its choices in reach of a thumb, the tab bar always there, text that follows the phone's text size, 44 pt touch targets. Android keeps the shop's dark look.
Colours are in `src/lib/theme.ts`, text styles and buttons in `src/components/ui.tsx`.

## Releases
`.github/workflows/release.yml` runs when the app changes on `main`, or from Actions > Phone apps, and sends the iPhone app to
TestFlight. The build number is the run
number plus 6; the version is in `app.json`. iPhone builds use Xcode 27 (Apple wants the iOS 27 SDK from April 2027).

Three runs, each started by a push to its branch. None has a camera, so your own room needs a real phone:
- `stage.yml` (branch `stage`): the 3D file reader, then just the iPhone's 3D view, photographed in every place
  (`modules/drakey-3d/test/look`). `[shelf]` does only the full shelves, `[closer]` the closer looks. `[phone]` in the commit message checks the camera code compiles too.
- `look.yml` (branch `look`): the app on a simulated iPhone with a picture of every screen; `[explore]` in the commit message
  does just a model's page and its Explore tab, `[dark]` adds dark mode. The built app is kept, so a change to the screens alone is quick.
- `store.yml` (branch `store`): the App Store's pictures, on a big iPhone and a big iPad. The words for its page are in `store/listing.json`.

This repo is public, so anyone can see a run's log and download its pictures: never point a test at a private design.
The signing keys are GitHub secrets, which logs and other people's copies of the repo don't get. Keep them out of the files.

Local work needs Node 22: `npm ci`, then `npm run typecheck` and `npx expo-doctor`.

Android: `play.yml` builds a signed bundle for Google Play and sends it to the internal testers, after the tests, with `[bundle]` in a commit message on the branch `droid`; see `store/play/README.md`.
`droid.yml` runs on the branch `droid`: it builds the app, taps through it on a pretend phone (`.maestro/droid.yaml`, `droid-own.yaml`) and keeps the pictures.
