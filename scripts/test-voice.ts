// Tutorial voice commands (npm test), with a stand-in for the browser's
// speech recognition: each spoken command acts once, errors are reported.
import assert from 'node:assert/strict';
import { TutorialVoiceCommander, type RecognitionCtor, type VoiceState } from '../src/utils/voiceCommander';

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

/** A fake recognition the test drives by hand. */
class FakeRecognition {
  static last: FakeRecognition | null = null;
  static starts = 0;
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onresult: ((e: { resultIndex: number; results: { transcript: string }[][] }) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  results: { transcript: string }[][] = [];
  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    FakeRecognition.starts++;
    this.onstart?.();
  }
  stop() {
    this.onend?.();
  }
  say(index: number, ...alts: string[]) {
    this.results[index] = alts.map((transcript) => ({ transcript }));
    this.onresult?.({ resultIndex: index, results: this.results });
  }
}
const Fake = FakeRecognition as unknown as RecognitionCtor;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log('Commandes vocales du tutoriel');

await test('mots reconnus dans la langue du jeu, sans faux positifs', () => {
  const v = new TutorialVoiceCommander('fr', Fake);
  const act = (s: string) => v.parseTranscript(s)?.action;
  assert.equal(act('Suivant !'), 'NEXT');
  assert.equal(act('précédent'), 'PREVIOUS');
  assert.equal(act('je veux passer le tutoriel'), 'SKIP');
  assert.equal(act('passe'), 'NEXT');
  assert.equal(act('okay'), 'NEXT');
  assert.equal(act('look at the bike'), 'UNKNOWN', '"ok" inside a word is not a command');
  v.setLanguage('ja');
  assert.equal(act('次へ'), 'NEXT');
  v.setLanguage('de');
  assert.equal(act('zurück bitte'), 'PREVIOUS');
});

await test('une commande dite une fois agit une seule fois (résultats provisoires puis définitif)', async () => {
  const v = new TutorialVoiceCommander('fr', Fake);
  const got: string[] = [];
  const states: VoiceState[] = [];
  let heard = '';
  v.onCommand((e) => got.push(e.action));
  v.onState((s, h) => {
    states.push(s);
    heard = h;
  });
  assert.equal(v.start(), true);
  const rec = FakeRecognition.last!;
  assert.equal(rec.lang, 'fr-FR');
  assert.ok(rec.continuous && rec.interimResults);
  assert.equal(states.at(-1), 'listening');
  rec.say(0, 'sui');
  rec.say(0, 'suivant');
  rec.say(0, 'suivant');
  await sleep(800);
  rec.say(0, 'suivant');
  assert.deepEqual(got, ['NEXT'], 'once for the same phrase');
  assert.equal(heard, 'suivant');
  rec.say(1, 'le précédent', 'le président');
  assert.deepEqual(got, ['NEXT', 'PREVIOUS']);
  // Another phrase too soon after: ignored (a double from the recognition)
  rec.say(2, 'suivant');
  assert.deepEqual(got, ['NEXT', 'PREVIOUS']);
  v.stop();
  assert.equal(states.at(-1), 'off');
});

await test('micro refusé, absent, pas de réseau, navigateur sans reconnaissance : état signalé', async () => {
  const errors: [string, VoiceState][] = [['not-allowed', 'denied'], ['audio-capture', 'nomic'], ['network', 'network']];
  for (const [err, want] of errors) {
    const v = new TutorialVoiceCommander('fr', Fake);
    let st: VoiceState = 'off';
    v.onState((s) => (st = s));
    v.start();
    FakeRecognition.last!.onerror?.({ error: err });
    FakeRecognition.last!.onend?.();
    assert.equal(st, want, err);
  }
  // Silence is normal: keeps listening, restarted when the browser ends the session
  const v = new TutorialVoiceCommander('fr', Fake);
  let st: VoiceState = 'off';
  v.onState((s) => (st = s));
  v.start();
  const before = FakeRecognition.starts;
  FakeRecognition.last!.onerror?.({ error: 'no-speech' });
  FakeRecognition.last!.onend?.();
  await sleep(300);
  assert.equal(FakeRecognition.starts, before + 1, 'listening again');
  assert.equal(st, 'listening');
  v.stop();
  const none = new TutorialVoiceCommander('fr', null);
  let s2: VoiceState = 'off';
  none.onState((s) => (s2 = s));
  assert.equal(none.start(), false);
  assert.equal(s2, 'unsupported');
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
