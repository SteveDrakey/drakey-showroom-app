// Puts an Android bundle on Google Play's Internal testing (private: only the people on the tester list), from GitHub Actions.
//   node scripts/play.mjs check            signs in, looks at what's there, tries a release without keeping it
//   node scripts/play.mjs send <file.aab>  uploads it and gives it to the internal testers
// There's no key. GitHub says which repo and branch this run is, and Google trusts this repo's main and droid branches only
// (Google Cloud project drakey-app-publishing, workload identity pool "github"). The account it signs in as can release to testing, never to the public.
import { readFile } from 'node:fs/promises';

const APP = 'uk.co.drakey.showroom', TRACK = 'internal';
const POOL = '//iam.googleapis.com/projects/542502892813/locations/global/workloadIdentityPools/github/providers/drakey-app';
const ACCOUNT = 'play-upload@drakey-app-publishing.iam.gserviceaccount.com';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

const [what, file] = process.argv.slice(2);
if (what !== 'check' && !(what === 'send' && file)) { console.error('check, or send <file.aab>'); process.exit(2); }

async function ask(name, url, options = {}) {
  const r = await fetch(url, options), text = await r.text();
  let body = {}; try { body = text ? JSON.parse(text) : {}; } catch { /* not JSON: the status says enough */ }
  if (!r.ok) throw Object.assign(new Error(`${name}: ${r.status} ${body.error?.message ?? body.error_description ?? r.statusText}`), { status: r.status });
  return body;
}
const json = (method, body, headers = {}) => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function signIn() {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: pass } = process.env;
  if (!url || !pass) throw new Error('This only works in GitHub Actions, in a job with "id-token: write"');
  const { value: github } = await ask('GitHub', `${url}&audience=${encodeURIComponent(`https:${POOL}`)}`, { headers: { authorization: `Bearer ${pass}` } });
  const { access_token: visitor } = await ask('Google sign-in', 'https://sts.googleapis.com/v1/token', json('POST', {
    audience: POOL, grantType: 'urn:ietf:params:oauth:grant-type:token-exchange', requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
    scope: 'https://www.googleapis.com/auth/cloud-platform', subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt', subjectToken: github,
  }));
  const { accessToken } = await ask('Google account', `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${ACCOUNT}:generateAccessToken`,
    json('POST', { scope: [SCOPE], lifetime: '1800s' }, { authorization: `Bearer ${visitor}` }));
  console.log(`::add-mask::${accessToken}`);
  return { authorization: `Bearer ${accessToken}` };
}

const auth = await signIn();
console.log('signed in to Google');
const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${APP}/edits`;
const { id } = await ask('New edit', base, json('POST', {}, auth));
const edit = `${base}/${id}`;
const release = (code, status) => ask('Release', `${edit}/tracks/${TRACK}`, json('PUT', { track: TRACK, releases: [{ versionCodes: [String(code)], status }] }, auth));
// Left to itself Google cancels a review that's under way and starts again with everything. This way it says so and changes nothing: run this job again once that review is over
const finish = how => ask(how, `${edit}:${how}${how === 'commit' ? '?changesInReviewBehavior=ERROR_IF_IN_REVIEW' : ''}`, { method: 'POST', headers: auth });
const draftOnly = e => /draft/i.test(e.message);   // Google may only take a draft until the app's first review. A draft waits for somebody to press the button

try {
  if (what === 'check') {
    const { tracks = [] } = await ask('Tracks', `${edit}/tracks`, { headers: auth });
    for (const t of tracks) for (const r of t.releases ?? []) console.log(`${t.track}: ${r.name ?? ''} ${(r.versionCodes ?? []).join(' ')} ${r.status}`);
    const now = tracks.find(t => t.track === TRACK)?.releases?.find(r => r.status === 'completed')?.versionCodes?.at(-1);
    if (!now) throw new Error('Nothing is out on internal testing yet');
    try { await release(now, 'completed'); await finish('validate'); console.log('Google would take a release straight to the internal testers'); }
    catch (e) { if (!draftOnly(e)) throw e; console.log(`::warning::Google would only take a draft for now: ${e.message}`); }
  } else {
    const bytes = await readFile(file);
    console.log(`sending ${file}, ${(bytes.length / 1e6).toFixed(1)} MB`);
    const { versionCode } = await ask('Upload', `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${APP}/edits/${id}/bundles?uploadType=media`,
      { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream' }, body: bytes });
    console.log(`Google has it as ${versionCode}`);
    try { await release(versionCode, 'completed'); await finish('commit'); console.log(`${versionCode} is out to the internal testers`); }
    catch (e) {
      if (!draftOnly(e)) throw e;
      await release(versionCode, 'draft'); await finish('commit');
      console.log(`::warning::${versionCode} is on Google Play as a draft. Play Console > Internal testing > Edit release > Save and publish gives it to the testers. (${e.message})`);
    }
  }
} finally {
  await fetch(edit, { method: 'DELETE', headers: auth }).catch(() => {});   // a check leaves nothing behind. After a commit there's nothing left to delete
}
