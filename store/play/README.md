# Google Play

Words and pictures are in `en-GB`. What to answer in the Play Console is below. Google's rules were read on 24 December 2026.

## Getting a build

Actions > "Android - bundle for Google Play" > Run workflow. It builds `drakey-showroom.aab`, signs it with the upload key in the repo's secrets
(`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, alias `upload`), keeps it with the run, as `play`, for 30 days, and sends it to Google Play's Internal testing. The workflow has to be
on `main` before Actions offers it. Until then, push to the branch `droid` with `[bundle]` in the commit message: that taps through the app first, then builds the same thing. To check a fix, `[only droid-own-quick]` runs that one test (`.maestro/droid-tests.json` has the names) and never builds a bundle.

The build number is the minutes since 1 December 2026, so it always goes up.

Google wants new apps to target Android 16 (API 36) from 31 August 2026. The app does.

## How it gets to Google

`scripts/play.mjs`, with no key anywhere. Google Cloud project `drakey-app-publishing` trusts GitHub Actions runs of this repo (by its ID) on `main` and `droid`, and lets them
sign in as `play-upload`. In the Play Console that account can see this app and release it to testing. It can't publish to the public, and it can't see any other app.
`[play check]` in a commit message on `droid` tries the sign-in and nothing else. To cut it off: Play Console > Users and permissions > play-upload > Remove.

## First time

Done on 24 December 2026, up to number 1: Google wants the first bundle put in by hand. The next one, with the 3D drawn by the app, went by itself on the 25th. That one, 2.1.0, has been public since 28 December 2026.

1. Test and release > Internal testing > new release. Take Google's offer to hold the app signing key (Play App Signing), then upload the `.aab`.
2. Try it on a real phone from the internal testing link.
3. Test and release > App integrity > App signing: copy the **app signing key's** SHA-256 into `assetlinks.draft.json` and put the file on the website at
   `/.well-known/assetlinks.json`, or links to a design open the website and not the app. Done on 28 December 2026: the real one's there, and the draft is only its shape.
4. Fill in the pages below, then send it for review.

Google's rule about 12 testers for 14 days is for personal accounts. This is an organisation's account, so it doesn't apply.

## Pictures

`images/phoneScreenshots` came from the `droid-store` tap-through (its artifact in "Android - 3D" and "Android - look" runs), 1080 x 2400, on 25 December 2026. The app draws the 3D in them itself.
Some runs keep the test phone's real clock and icons in the top bar: take the pictures from one that says 10:00. None of them shows the printers' cameras, and none should: what's on the bed is
somebody's order.
`images/tenInchScreenshots` is the same from `droid-store-tablet`, 1920 x 1080.

## Store settings

| | |
|---|---|
| App or game | App |
| Category | Shopping |
| Free or paid | Free |
| Website | https://print-showcase.drakey.co.uk |
| Privacy policy | https://print-showcase.drakey.co.uk/privacy |
| Email | Google needs one and shows it to everybody. Pick one that's meant for that |

## App access

Some parts are restricted. Instructions, with no username or password:

> There is no account or sign-in, and nearly everything can be used straight away. Collection > My Designs is for customers we're making a design for. We send them a private link or a 4-digit code. To try it without one, leave the box empty and tap Open Design: that opens an example, set out on one of our own models. Comments on the example stay on the phone.

## Ads

No, the app has no ads.

## Advertising ID

No. The app has no analytics or advertising code in it.

## Content rating

Category: all other app types. No to violence, fear, sex, bad language, drugs, gambling and crude humour.

- Can users interact or exchange content? **Yes.** Customers can comment on a design we're making for them. Only people with its private link see the comments. We read all of them and can remove any.
- Does it share the user's location with others? No.
- Can people buy digital goods in it? No. The models are physical, and they're sold on Etsy.
- Is it a web browser or search engine? No.

## Target audience

18 and over. An Etsy account is for adults, and the app isn't made for children. Could it appeal to children without meaning to? No.

## Data safety

Filled in as a draft on 25 December 2026, with the privacy policy's address. Google won't take it until Target audience is done.

- Does the app collect or share any of the data types? **Yes** (comments and crash reports).
- Is it all encrypted on its way? **Yes.**
- Can people ask for it to be deleted? **Yes.** The link Google wants: https://print-showcase.drakey.co.uk/privacy#delete. They can delete their own comment in the app, or message us on Etsy for anything else. Crash reports go after 90 days.
- Accounts: the app doesn't have them.

| Data | Collected | Shared | Kept | Needed or optional | Why |
|---|---|---|---|---|---|
| Personal info > Name | Yes | No | Yes | Optional | App functionality |
| App activity > Other user-generated content | Yes | No | Yes | Optional | App functionality |
| App info and performance > Crash logs | Yes | No | Yes | Optional | Analytics |
| App info and performance > Diagnostics | Yes | No | Yes | Optional | Analytics |

Crash logs and diagnostics: whether a version opened, and what went wrong if it didn't (`Reports.kt`). There's a switch for them in About, and nothing in them says whose phone it is.
Google counts finding and fixing crashes as Analytics; Apple counts it as App Functionality.

Everything else is No:

- The collection, wish list and settings stay on the phone.
- The website counts how many 3D models a connection opens, by a scrambled copy of the address, in memory only. That isn't one of Google's data types, and it's never saved.
- The website's host keeps short-lived request logs on our behalf. That's a service provider.
- Etsy, Google Earth and other sites open outside the app.

## Other declarations

News app: no. Government app: no. Financial features: none. Health: none. Photo and video permissions: none asked for. Foreground services: none.

## Countries

Everywhere Google offers except China, the same as on the App Store. It started on 25 December 2026 without the 27 EU countries; they were added on 28 December 2026, and Google has that to review.
