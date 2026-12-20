// The phone (npm test): its settings (the TENZA turquoise frame by default,
// unknown values back to the defaults), the clock, the search (also under the
// apps' former names), the dock, the wallpaper crop, the notifications; the
// phone in the hand (out in 0.35 s, put away at once by a fall; the rider's
// arm reaching it, the head bent down, the glance at the road); first person
// (held so its screen fills 80 % of the view); the multiplayer "ph" flag; the
// 3D model: the phone the game builds (anchors, screens' texture coordinates,
// triangle budgets, level of detail, the LED's three blinks, the case) and
// the designer's .glb (scripts/phone-asset.mjs run on a small phone built
// here, then read back as the game reads it).
import assert from 'node:assert/strict';
import * as THREE from 'three';

// Minimal localStorage for Node
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const ph = await import('../src/systems/Phone');
const pm = await import('../src/game/engine/PhoneModel');
const { PilotRig, loadPilot } = await import('../src/game/engine/PilotModel');
const { sanitizePresence, PROTOCOL_VERSION } = await import('../src/multiplayer/protocol');
const asset = await import('./phone-asset.mjs');
const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');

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

console.log('Téléphone');

await test('réglages : cadre TENZA turquoise par défaut, valeurs inconnues ramenées aux défauts, choix gardés', () => {
  assert.equal(ph.DEFAULT_PHONE_SETTINGS.frame, 'tenza');
  assert.equal(ph.sanitizePhoneSettings({}).frame, 'tenza');
  assert.equal(ph.sanitizePhoneSettings({ frame: 'gold' }).frame, 'tenza');
  assert.equal(ph.sanitizePhoneSettings({ frame: 'black' }).frame, 'black');
  const s = ph.sanitizePhoneSettings({ showInHand: 'yes', fpHeadDown: false, dock: ['tenza', 'nope'] });
  assert.equal(s.showInHand, true);
  assert.equal(s.fpHeadDown, false);
  assert.ok(!s.dock.includes('nope'));
});

await test('horloge : 24 h sauf en anglais (ou au choix), minutes justes', () => {
  assert.equal(ph.uses24h('fr', null), true);
  assert.equal(ph.uses24h('en', null), false);
  assert.equal(ph.uses24h('en', true), true);
  assert.equal(ph.phoneClock(13.75, true), '13:45');
  assert.equal(ph.phoneClock(13.75, false), '1:45 PM');
  assert.equal(ph.phoneClock(0.5, false), '12:30 AM');
  assert.equal(ph.phoneClock(24.25, true), '00:15');
});

await test('recherche : par nom, puis par ancien nom, puis description ; sans accents ni apostrophes', () => {
  const entries = [
    { id: 'tenza' as const, appName: 'TENZA', oldName: 'Garage', desc: 'Planches, atelier' },
    { id: 'insurance' as const, appName: 'Assur’Hover', oldName: 'Assurance', desc: 'Contrat' },
    { id: 'charging' as const, appName: 'VoltMap', oldName: 'Recharge', desc: 'Bornes' },
  ];
  assert.deepEqual(ph.searchApps('assurhover', entries), ['insurance']);
  assert.deepEqual(ph.searchApps('garage', entries), ['tenza']);
  assert.deepEqual(ph.searchApps('bornes', entries), ['charging']);
  assert.equal(ph.searchApps('', entries).length, 3);
});

await test('dock : 4 apps au plus, déplacer à gauche / à droite', () => {
  const full = ph.toggleDock(['tenza', 'map', 'challenges', 'pause'], 'settings');
  assert.equal(full.full, true);
  assert.deepEqual(ph.toggleDock(['tenza', 'map'], 'map').dock, ['tenza']);
  assert.deepEqual(ph.moveInDock(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(ph.moveInDock(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
});

await test('fond d’écran : la forme du téléphone, zoom, gardé dans l’image, jamais agrandi au-delà de 720 × 1480', () => {
  const c = ph.wallpaperCrop(4000, 3000, 1, 0.5, 0.5);
  assert.ok(Math.abs(c.sw / c.sh - ph.PHONE_W / ph.PHONE_H) < 1e-6);
  assert.equal(c.sh, 3000);
  const z = ph.wallpaperCrop(4000, 3000, 2, 0, 0);
  assert.equal(z.sx, 0);
  assert.equal(z.sy, 0);
  assert.ok(Math.abs(z.sh - 1500) < 1e-6);
  assert.ok(c.outW <= ph.WALL_MAX_W && c.outH <= ph.WALL_MAX_H);
});

await test('notifications : les plus récentes d’abord, chacune une fois, 30 au plus', () => {
  const a = ph.pushNotifications([], [{ id: 1, text: 'a', tone: 'info', createdAt: 1 }, { id: 2, text: 'b', tone: 'info', createdAt: 2 }]);
  assert.deepEqual(a.map((n) => n.id), [2, 1]);
  const b = ph.pushNotifications(a, [{ id: 2, text: 'b', tone: 'info', createdAt: 2 }, { id: 3, text: 'c', tone: 'success', createdAt: 3 }]);
  assert.deepEqual(b.map((n) => n.id), [3, 2, 1]);
  const many = ph.pushNotifications([], Array.from({ length: 40 }, (_, i) => ({ id: i + 1, text: '', tone: 'info' as const, createdAt: i })));
  assert.equal(many.length, 30);
});

await test('téléphone en main : sorti en 0,35 s (courbe douce), rangé aussitôt par une chute', () => {
  let v = 0;
  for (let i = 0; i < 7; i++) v = ph.phonePoseStep(v, 1, 0.05, false);
  assert.ok(Math.abs(v - 1) < 1e-9, `after 0.35 s: ${v}`);
  assert.ok(ph.phonePoseStep(0, 1, 0.1, false) < 0.3);
  assert.equal(ph.phonePoseStep(0.8, 1, 0.016, true), 0, 'a fall puts it away at once');
  assert.equal(ph.phonePoseEase(0), 0);
  assert.equal(ph.phonePoseEase(1), 1);
  assert.equal(ph.phonePoseEase(0.5), 0.5);
  assert.ok(ph.phonePoseEase(0.1) < 0.1 && ph.phonePoseEase(0.9) > 0.9, 'soft start and end');
});

await test('multijoueur : drapeau ph (téléphone en main) gardé, valeurs fausses ignorées', () => {
  const base = { v: PROTOCOL_VERSION, code: 'ABCD-EFGH', name: 'R', x: 0, y: 0, z: 0 };
  assert.equal(sanitizePresence({ ...base, ph: 1 })?.ph, 1);
  assert.equal(sanitizePresence({ ...base, ph: 'yes' })?.ph, undefined);
  assert.equal(sanitizePresence({ ...base })?.ph, undefined);
});

await test('modèle construit par le jeu : ancres prise / écran / pouce / poche, UV des écrans dans 0…1 (seuls les écrans et le nom en ont), LOD0 ≤ 2 500 et LOD1 ≤ 150 triangles', () => {
  const p = pm.proceduralPhone();
  for (const id of pm.PHONE_ANCHOR_IDS) assert.ok(p.anchors[id], id);
  assert.equal(p.anchors.grip.name, 'ANC_Prise');
  assert.ok(p.anchors.screen.position.z > 0 && p.anchors.grip.position.z < 0, 'screen in front, grip on the back');
  for (const s of [p.screen0, p.screen1]) {
    const uv = s.geometry.getAttribute('uv');
    assert.ok(uv, s.name);
    for (let i = 0; i < uv.count; i++) {
      assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1, `${s.name} uv ${i}`);
    }
  }
  for (const g of [p.lod0, p.lod1]) {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m === p.screen0 || m === p.screen1 || m.name === 'PHONE_Marquage') return;
      assert.equal(m.geometry.getAttribute('uv'), undefined, `${m.name} has no texture coordinates`);
    });
  }
  const t0 = pm.triangleCount(p.lod0), t1 = pm.triangleCount(p.lod1);
  assert.ok(t0 <= pm.LOD0_MAX_TRIS, `LOD0 ${t0}`);
  assert.ok(t1 <= pm.LOD1_MAX_TRIS, `LOD1 ${t1}`);
  assert.ok(t0 > 300, 'a real model');
  assert.equal(p.frameMaterial.name, 'Cadre_Metal');
  assert.deepEqual(p.accentMaterials.map((m) => m.name), ['Emissif_Lisere', 'Emissif_Notif']);
  assert.ok(p.notifLed && p.case, 'LED and case');
});

await test('détail : téléphone du joueur LOD0 dès la qualité moyenne (LOD1 en légère / mobile) ; autres joueurs LOD1, LOD0 à moins de 4 m en haute / ultra', () => {
  const p = pm.proceduralPhone();
  const own = new pm.PhoneProp(p, { own: true, light: false });
  for (const [mode, lod] of [['standard', 0], ['high', 0], ['ultra', 0], ['light', 1], ['mobile', 1]] as const) {
    own.setQuality(mode);
    own.update(0, 1, 0);
    assert.equal(own.level, lod, mode);
  }
  const other = new pm.PhoneProp(p, { own: false, light: false });
  other.setQuality('high');
  other.update(0, 1, 0, 10);
  assert.equal(other.level, 1, 'far');
  other.update(0, 1, 0, 3);
  assert.equal(other.level, 0, 'within 4 m');
  other.setQuality('standard');
  other.update(0, 1, 0, 3);
  assert.equal(other.level, 1, 'standard: always LOD1');
  // put away: nothing drawn
  own.setQuality('standard');
  own.update(0, 0, 0);
  assert.equal(own.object.children.filter((c) => c.type === 'Group' && c.visible).length, 0);
});

await test('LED de notification : 3 clignements (0,15 s allumée, 0,15 s éteinte), seulement téléphone sorti ; coque au choix, dragonne cachée', () => {
  const prop = new pm.PhoneProp(pm.proceduralPhone(), { own: true, light: false });
  prop.notify(10);
  const at = (t: number) => {
    prop.update(t, 1, 0);
    return prop.lit;
  };
  assert.deepEqual([10.05, 10.2, 10.35, 10.5, 10.65, 10.8, 10.95].map(at), [true, false, true, false, true, false, false]);
  prop.notify(20);
  prop.update(20.05, 0, 0);
  assert.equal(prop.lit, false, 'in the pocket: not seen');
  const cases: THREE.Object3D[] = [];
  prop.object.traverse((o) => { if (o.userData.kind === 'case') cases.push(o); });
  assert.ok(cases.length > 0);
  prop.setCase(true);
  assert.ok(cases.every((c) => c.visible));
  prop.setCase(false);
  assert.ok(cases.every((c) => !c.visible));
});

await test('1re personne : tenu pour que l’écran remplisse 80 % de la hauteur de la vue, 28° sous les yeux', () => {
  const h = 0.239;
  for (const fov of [62, 68, 84]) {
    const d = pm.fpPhoneDistance(h, fov);
    const seen = (2 * Math.atan(h / 2 / d) * 180) / Math.PI;
    assert.ok(Math.abs(seen - 0.8 * fov) < 1e-6, `fov ${fov}: ${seen}`);
  }
  const eye = new THREE.Vector3(0, 1.8, 0);
  const p = pm.fpScreenPoint(eye, 0, 0.3, new THREE.Vector3());
  assert.ok(Math.abs(p.distanceTo(eye) - 0.3) < 1e-9);
  assert.ok(Math.abs(Math.atan2(eye.y - p.y, p.z) * 180 / Math.PI - 28) < 1e-6);
  assert.ok(Math.abs(p.x) < 1e-9);
});

await test('pilote : la paume atteint le téléphone devant la poitrine, la tête se baisse vers lui ; coup d’œil = tête relevée ; rangé = caché', async () => {
  const t = await loadPilot();
  assert.ok(t, 'rider model read');
  const rig = new PilotRig(t!, false);
  const motion = { dt: 0.05, mounted: false, crouch: 0, pitch: 0, sway: 0, airborne: false, phase: 0, walking: false, bob: 0 };
  for (let i = 0; i < 20; i++) rig.pose({ ...motion, phone: 0 });
  const headDown0 = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.head.quaternion).y;
  assert.equal(rig.phoneSlot.visible, false, 'put away');
  for (let i = 0; i < 20; i++) rig.pose({ ...motion, phone: 1, glance: 0 });
  assert.equal(rig.phoneSlot.visible, true);
  rig.group.updateMatrixWorld(true);
  const slot = rig.phoneSlot.getWorldPosition(new THREE.Vector3());
  assert.ok(slot.z > 0.25 && slot.y > 1.2 && slot.y < 1.6 && slot.x < 0, `in front of the chest, on the right: ${slot.toArray().map((v) => v.toFixed(2))}`);
  const look = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.head.quaternion);
  assert.ok(look.y < headDown0 - 0.3, `head bent down (${look.y.toFixed(2)})`);
  for (let i = 0; i < 20; i++) rig.pose({ ...motion, phone: 1, glance: 1 });
  const up = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.head.quaternion);
  assert.ok(Math.abs(up.y - headDown0) < 0.05, 'glancing: back to the road');
  // screen towards the face: its normal points up and back
  const n = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.phoneSlot.getWorldQuaternion(new THREE.Quaternion()));
  assert.ok(n.y > 0.3 && n.z < 0, `screen faces the rider (${n.toArray().map((v) => v.toFixed(2))})`);
});

// --- The designer's .glb: a small phone with the same names, converted and read back ------------

/** A .glb from nodes and quads (positions, normals, optional uvs, indices). */
function buildGlb(): Buffer {
  const json: Record<string, any> = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  const chunks: Buffer[] = [];
  let offset = 0;
  const view = (data: Buffer, target: number) => {
    chunks.push(data);
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length, target });
    offset += data.length;
    return json.bufferViews.length - 1;
  };
  const mats = new Map<string, number>();
  const mat = (name: string) => {
    if (!mats.has(name)) {
      json.materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } });
      mats.set(name, json.materials.length - 1);
    }
    return mats.get(name)!;
  };
  /** One quad w × h at z (facing +z), material; every quad has texture coordinates (the converter keeps the screens' only). */
  const quad = (w: number, h: number, z: number, material: string) => {
    const p = new Float32Array([-w / 2, -h / 2, z, w / 2, -h / 2, z, w / 2, h / 2, z, -w / 2, h / 2, z]);
    const n = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const t = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
    const idx = new Uint16Array([0, 1, 2, 0, 2, 3, 0, 0]);
    const acc = (bv: number, count: number, type: string, ct: number, extra: object = {}) => {
      json.accessors.push({ bufferView: bv, componentType: ct, count, type, ...extra });
      return json.accessors.length - 1;
    };
    const attributes: Record<string, number> = {
      POSITION: acc(view(Buffer.from(p.buffer), 34962), 4, 'VEC3', 5126, { min: [-w / 2, -h / 2, z], max: [w / 2, h / 2, z] }),
      NORMAL: acc(view(Buffer.from(n.buffer), 34962), 4, 'VEC3', 5126),
      TEXCOORD_0: acc(view(Buffer.from(t.buffer), 34962), 4, 'VEC2', 5126),
    };
    const indices = acc(view(Buffer.from(idx.buffer), 34963), 6, 'SCALAR', 5123);
    json.meshes.push({ primitives: [{ attributes, indices, material: mat(material) }] });
    return json.meshes.length - 1;
  };
  const node = (o: Record<string, unknown>) => {
    json.nodes.push(o);
    return json.nodes.length - 1;
  };
  const root = node({ name: 'PHONE', children: [] });
  const lod0 = node({ name: 'PHONE_LOD0', children: [] });
  const lod1 = node({ name: 'PHONE_LOD1', children: [] });
  json.nodes[root].children.push(lod0, lod1);
  json.nodes[lod0].children.push(
    node({ name: 'PHONE_Corps', mesh: quad(0.072, 0.155, -0.004, 'Cadre_Metal') }),
    node({ name: 'PHONE_Ecran', mesh: quad(0.066, 0.149, 0.0045, 'Ecran') }),
    node({ name: 'PHONE_LED_Notif', mesh: quad(0.002, 0.002, 0.005, 'Emissif_Notif') }),
    node({ name: 'PHONE_Coque', extras: { kind: 'case' }, mesh: quad(0.075, 0.158, -0.005, 'Coque') }),
  );
  json.nodes[lod1].children.push(
    node({ name: 'PHONE_LOD1_Corps', mesh: quad(0.072, 0.155, -0.004, 'Cadre_Metal') }),
    node({ name: 'PHONE_LOD1_Ecran', mesh: quad(0.066, 0.149, 0.0045, 'Ecran') }),
  );
  for (const [name, id, y, z] of [['ANC_Prise', 'grip', -0.03, -0.004], ['ANC_Ecran', 'screen', 0, 0.0045], ['ANC_Pouce', 'thumb', -0.035, 0.008], ['ANC_Poche', 'pocket', -0.0775, 0]] as const) {
    json.nodes[root].children.push(node({ name, translation: [0, y, z], extras: { kind: 'anchor', id, rot_x: id === 'grip' ? 90 : 0, rot_y: 0, rot_z: 0 } }));
  }
  // an accessor nothing uses (dropped by the converter)
  json.accessors.push({ bufferView: view(Buffer.alloc(48), 34962), componentType: 5126, count: 4, type: 'VEC3' });
  const bin = Buffer.concat(chunks);
  json.buffers.push({ byteLength: bin.length });
  return asset.writeGlb(json, bin);
}

await test('convertisseur (scripts/phone-asset.mjs) : noms, extras et ancres gardés, UV seulement sur les écrans, données inutiles retirées, vérifications', () => {
  const src = buildGlb();
  const { glb, report } = asset.convertPhoneGlb(src);
  assert.deepEqual(report.problems, []);
  assert.deepEqual(report.anchors, { grip: 'ANC_Prise', screen: 'ANC_Ecran', thumb: 'ANC_Pouce', pocket: 'ANC_Poche' });
  assert.equal(report.lod0, 8);
  assert.equal(report.lod1, 4);
  assert.equal(report.screens, 2);
  assert.deepEqual(report.uv, [0, 1]);
  assert.equal(report.uvRemoved, 4, 'body, LED, case, LOD1 body');
  assert.equal(report.uvKept, 2);
  assert.ok(glb.length < src.length, 'smaller');
  const { json } = asset.readGlb(glb);
  const prim = (name: string) => json.meshes[json.nodes.find((n: { name: string }) => n.name === name).mesh].primitives[0];
  assert.equal(prim('PHONE_Corps').attributes.TEXCOORD_0, undefined);
  assert.notEqual(prim('PHONE_Ecran').attributes.TEXCOORD_0, undefined);
  assert.equal(json.nodes.find((n: { name: string }) => n.name === 'ANC_Prise').extras.rot_x, 90);
  // budgets checked
  assert.throws(() => asset.readGlb(Buffer.from('nope')));
  assert.ok(asset.checkPhone({ ...json, nodes: json.nodes.filter((n: { name: string }) => n.name !== 'ANC_Poche') }, asset.readGlb(glb).bin).problems.some((p: string) => p.includes('pocket')));
});

await test('lecture par le jeu (partsFromScene) : LOD0 / LOD1 séparés, écrans, LED par matériau, coque, matériaux remplacés par nom et partagés, ancres (rot_x en degrés)', async () => {
  const { glb } = asset.convertPhoneGlb(buildGlb());
  const ab = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer;
  const gltf = await new GLTFLoader().parseAsync(ab, '');
  const parts = pm.partsFromScene(gltf.scene);
  assert.equal(parts.source, 'glb');
  assert.equal(parts.lod0.children.length, 4);
  assert.equal(parts.lod1.children.length, 2);
  assert.equal(parts.screen0.name, 'PHONE_Ecran');
  assert.equal(parts.screen1.name, 'PHONE_LOD1_Ecran');
  assert.ok(parts.screen0.geometry.getAttribute('uv'));
  assert.equal(parts.notifLed?.name, 'PHONE_LED_Notif');
  assert.equal(parts.case?.name, 'PHONE_Coque');
  const proc = pm.proceduralPhone();
  const body = parts.lod0.getObjectByName('PHONE_Corps') as THREE.Mesh;
  assert.equal(body.material, proc.frameMaterial, 'the shared Cadre_Metal');
  assert.equal((parts.notifLed!.material as THREE.Material), proc.accentMaterials[1]);
  assert.ok(Math.abs(parts.anchors.grip.position.y + 0.03) < 1e-6);
  const e = new THREE.Euler().setFromQuaternion(parts.anchors.grip.quaternion);
  assert.ok(Math.abs(e.x - Math.PI / 2) < 1e-6, 'rot_x 90°');
  // a phone made of it works like the game's own
  const prop = new pm.PhoneProp(parts, { own: true, light: false });
  prop.update(0, 1, 0);
  assert.equal(prop.level, 0);
  assert.ok(Math.abs(prop.screenSize.y - 0.149 * pm.PHONE_SCALE) < 1e-6);
});

await test('module livré (src/assets/models/phoneModel.ts) : lu s’il est rempli, sinon le jeu construit son téléphone', async () => {
  const { default: data } = await import('../src/assets/models/phoneModel');
  const loaded = await pm.loadPhoneModel();
  if (!data) {
    assert.equal(loaded, null);
    const parts = await pm.phoneParts();
    assert.equal(parts.source, 'procedural');
    return;
  }
  assert.ok(loaded, 'the converted model is read');
  for (const id of pm.PHONE_ANCHOR_IDS) assert.ok(loaded!.anchors[id], id);
  assert.ok(pm.triangleCount(loaded!.lod0) <= pm.LOD0_MAX_TRIS);
  assert.ok(pm.triangleCount(loaded!.lod1) <= pm.LOD1_MAX_TRIS);
  const uv = loaded!.screen0.geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) assert.ok(uv.getX(i) >= -1e-4 && uv.getX(i) <= 1 + 1e-4 && uv.getY(i) >= -1e-4 && uv.getY(i) <= 1 + 1e-4);
});

await test('Sonix : liens de musique de toutes les plateformes (lecteurs officiels intégrés, fichier audio, sinon ouvert sur son site), gardés dans le navigateur', async () => {
  const { musicLink } = await import('../src/systems/musicLinks');
  const { linkMusic } = await import('../src/systems/linkMusic');
  // (ids made up: only their form counts)
  const cases: [string, string, string, string][] = [
    ['https://www.youtube.com/watch?v=abcdefghijk', 'youtube', 'embed', 'https://www.youtube-nocookie.com/embed/abcdefghijk?'],
    ['https://music.youtube.com/watch?v=abcdefghijk&list=X', 'youtube', 'embed', 'https://www.youtube-nocookie.com/embed/abcdefghijk?'],
    ['https://open.spotify.com/intl-fr/track/4uLU6hMCjMI75M1A2tKUQC?si=x', 'spotify', 'embed', 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC'],
    ['open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', 'spotify', 'embed', 'https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M'],
    ['https://soundcloud.com/artiste/un-morceau', 'soundcloud', 'embed', 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartiste%2Fun-morceau'],
    ['https://www.deezer.com/fr/track/3135556', 'deezer', 'embed', 'https://widget.deezer.com/widget/dark/track/3135556'],
    ['https://music.apple.com/ca/album/un-album/1440857781?i=1440857795', 'apple', 'embed', 'https://embed.music.apple.com/ca/album/un-album/1440857781?i=1440857795'],
    ['https://vimeo.com/76979871', 'vimeo', 'embed', 'https://player.vimeo.com/video/76979871'],
    ['https://www.mixcloud.com/artiste/un-mix/', 'mixcloud', 'embed', 'https://player-widget.mixcloud.com/widget/iframe/?'],
    ['https://exemple.org/sons/Mon%20Morceau.mp3', 'audio', 'audio', 'https://exemple.org/sons/Mon%20Morceau.mp3'],
    ['https://artiste.bandcamp.com/track/un-morceau', 'web', 'open', 'https://artiste.bandcamp.com/track/un-morceau'],
    ['http://tidal.com/browse/track/1234', 'web', 'open', 'https://tidal.com/browse/track/1234'],
  ];
  for (const [url, platform, kind, src] of cases) {
    const l = musicLink(url);
    assert.ok(l, url);
    assert.equal(l!.platform, platform, url);
    assert.equal(l!.kind, kind, url);
    assert.ok(l!.src.startsWith(src), `${url} → ${l!.src}`);
  }
  assert.equal(musicLink('https://exemple.org/sons/Mon%20Morceau.mp3')!.label, 'Mon Morceau');
  for (const bad of ['', 'bonjour', 'pas un lien', 'javascript:alert(1)', 'ftp://exemple.org/a.mp3']) assert.equal(musicLink(bad), null, bad);
  // the saved list: added first, played, removed; kept between sessions
  linkMusic._reset();
  localStorage.removeItem('tenza-sonix-links');
  const a = linkMusic.add('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', ' Mon titre ')!;
  const b = linkMusic.add('https://artiste.bandcamp.com/track/un-morceau')!;
  assert.equal(linkMusic.add('bonjour'), null);
  assert.deepEqual(linkMusic.links.map((s) => s.id), [b.id, a.id]);
  assert.equal(a.title, 'Mon titre');
  assert.ok(linkMusic.play(a.id) && linkMusic.current?.link.platform === 'spotify');
  assert.equal(linkMusic.play(b.id), false, 'opened on its site');
  linkMusic.add('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
  assert.deepEqual(linkMusic.links.map((s) => s.id), [a.id, b.id], 'the same link moved first');
  linkMusic._reset();
  assert.equal(linkMusic.links.length, 2, 'kept in the browser');
  linkMusic.play(a.id);
  linkMusic.remove(a.id);
  assert.equal(linkMusic.current, null);
  assert.equal(linkMusic.links.length, 1);
  localStorage.removeItem('tenza-sonix-links');
  linkMusic._reset();
});

await test('Sonix : la musique sort du hoverboard (plus faible en s’éloignant, rangée quand il est éteint)', async () => {
  const { musicLink, linkVolumeMessage } = await import('../src/systems/musicLinks');
  const { linkMusic } = await import('../src/systems/linkMusic');
  const { distanceGain, MUSIC_REF_M } = await import('../src/utils/musicDistance');
  // the panner's model: full near the board, quieter far away, never louder
  assert.equal(distanceGain(0), 1);
  assert.equal(distanceGain(MUSIC_REF_M), 1);
  assert.ok(distanceGain(30) < 0.35 && distanceGain(30) > 0.2, String(distanceGain(30)));
  assert.ok(distanceGain(200) < distanceGain(30));
  assert.equal(distanceGain(5000), distanceGain(400));
  // the players that take a volume: YouTube (its JS API on), SoundCloud, Vimeo; the others: none
  const yt = musicLink('https://www.youtube.com/watch?v=abcdefghijk')!;
  assert.ok(yt.src.includes('enablejsapi=1'));
  const m = linkVolumeMessage(yt, 0.42)!;
  assert.equal(m[0].origin, 'https://www.youtube-nocookie.com');
  assert.deepEqual(JSON.parse(m[1].data), { event: 'command', func: 'setVolume', args: [42], id: 'tenza-link', channel: 'widget' });
  assert.deepEqual(JSON.parse(linkVolumeMessage(musicLink('https://soundcloud.com/artiste/morceau')!, 0.5)![0].data), { method: 'setVolume', value: 50 });
  assert.deepEqual(JSON.parse(linkVolumeMessage(musicLink('https://vimeo.com/123456')!, 1.7)![0].data), { method: 'setVolume', value: 1 });
  assert.equal(linkVolumeMessage(musicLink('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')!, 0.5), null);
  // board off: the link is put away, kept; on again: it goes on (an audio file from where it was)
  linkMusic._reset();
  localStorage.removeItem('tenza-sonix-links');
  const a = linkMusic.add('https://exemple.org/musique/titre.mp3')!;
  linkMusic.play(a.id);
  linkMusic.setHeld(true);
  linkMusic.setResumeAt(83.5);
  assert.ok(linkMusic.held && linkMusic.current?.saved.id === a.id, 'kept while off');
  linkMusic.setHeld(false);
  assert.equal(linkMusic.resumeAt, 83.5);
  linkMusic.play(a.id);
  assert.equal(linkMusic.resumeAt, 0, 'played again: from the start');
  localStorage.removeItem('tenza-sonix-links');
  linkMusic._reset();
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
