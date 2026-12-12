// Is every relay the app uses alive and answering? Opens each one, asks for 5 notes, and reports the time to
// connect, the time to the end-of-stored-events marker, how many notes came back, and whether the relay asked
// for NIP-42 auth first (such a relay silently ignores requests from an app that does not log in to it).
// Run:  pnpm relays
// 2026-11-15: each of these opened in under half a second and answered a request. Things to keep out:
//  - relay.nsec.app: it needs NIP-42 auth; a request there silently gets nothing. Never for the signer.
//  - relay.nostr.band: did not connect.
//  - relay.damus.io: connects but never answered a request, so anything waiting on it waits for ever.
// Re-run the probe before adding a relay; relays come and go.

import { CONTENT_RELAYS, LIVE_RELAY, LOOKUP_RELAYS, RADIO_RELAY, SIGNER_RELAYS } from '../src/lib/relays.ts';

const TIMEOUT_MS = 8000;
// Each relay is asked for what the app reads there: notes by default, stations on the radio relay (which refuses
// plain notes) and live shows on the live relay.
const KIND_OF_ROLE = { radio: 31237, live: 30311 };
const roles = new Map();
for (const [role, list] of [['content', CONTENT_RELAYS], ['lookup', LOOKUP_RELAYS], ['signer', SIGNER_RELAYS], ['radio', [RADIO_RELAY]], ['live', [LIVE_RELAY]]]) {
  for (const url of list) roles.set(url, [...(roles.get(url) ?? []), role]);
}

const kindFor = url => roles.get(url).map(role => KIND_OF_ROLE[role]).find(Boolean) ?? 1;

function probe(url) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const r = { url, open: null, eose: null, events: 0, auth: false, note: '' };
    let finished = false;
    let ws;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* already closed */ }
      resolve(r);
    };
    const timer = setTimeout(() => { r.note ||= `no answer in ${TIMEOUT_MS / 1000}s`; finish(); }, TIMEOUT_MS);
    try { ws = new WebSocket(url); } catch (e) { r.note = String(e); finish(); return; }
    ws.onopen = () => { r.open = Date.now() - t0; ws.send(JSON.stringify(['REQ', 'probe', { kinds: [kindFor(url)], limit: 5 }])); };
    ws.onerror = () => { if (finished) return; r.note ||= 'could not connect'; finish(); }; // after an answer, closing can raise one: not a failure
    ws.onmessage = event => {
      let m; try { m = JSON.parse(event.data); } catch { return; }
      if (m[0] === 'AUTH') r.auth = true;
      if (m[0] === 'EVENT') r.events += 1;
      if (m[0] === 'EOSE') { r.eose = Date.now() - t0; finish(); }
      if (m[0] === 'CLOSED') { r.note = `closed: ${m[2]}`; finish(); }
    };
  });
}

const results = await Promise.all([...roles.keys()].map(probe));
let bad = 0;
for (const r of results) {
  // A relay that asks for AUTH and then sends nothing ignores apps that do not log in; one that still answers is fine.
  const healthy = r.eose !== null && !(r.auth && r.events === 0);
  if (!healthy) bad += 1;
  const open = r.open === null ? '-' : `${r.open} ms`;
  const eose = r.eose === null ? '-' : `${r.eose} ms`;
  console.log(`${healthy ? 'ok ' : 'BAD'} ${r.url.padEnd(28)} ${roles.get(r.url).join('+').padEnd(16)} open ${open.padStart(7)}  answered ${eose.padStart(7)}  notes ${r.events}  ${r.auth ? (healthy ? 'asks AUTH, answers anyway  ' : 'AUTH required  ') : ''}${r.note}`);
}
console.log(bad === 0 ? '\nAll relays answered.' : `\n${bad} relay(s) need attention: take them out of src/lib/relays.ts.`);