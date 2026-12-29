// The TENZA identity card as shown (the check on the motorway, the TENZA app):
// the photo is the rider's looks as registered (systems/IdentityCard), drawn
// once by a small renderer of its own, then kept as a picture.
import React, { useEffect, useState } from 'react';
import * as THREE from 'three';
import { PilotRig, loadPilot } from '../game/engine/PilotModel';
import { HEAD_GEAR, headGear } from '../game/engine/HeadGear';
import { Visor, loadVisor } from '../game/engine/VisorModel';
import { encodeLook } from '../data/character';
import { VISOR_FILES } from '../data/accessories';
import type { IdCard } from '../systems/IdentityCard';
import { t, type SupportedLanguage } from '../utils/i18n';

const W = 240, H = 300;
const photos = new Map<string, Promise<string | null>>();

async function draw(card: Pick<IdCard, 'look' | 'gear'>): Promise<string | null> {
  const visorId = card.gear.find((id) => VISOR_FILES[id]);
  const [pilot, visor] = await Promise.all([loadPilot(), visorId === undefined ? null : loadVisor(visorId)]);
  if (!pilot) return null;
  let r: THREE.WebGLRenderer | null = null;
  try {
    r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setSize(W, H, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb9cbd6);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7280, 1.9));
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(1, 2.6, 3);
    scene.add(key);
    const rig = new PilotRig(pilot, false);
    rig.setLook(card.look);
    rig.helmet = card.gear.includes(0) || card.gear.includes(5);
    const neon = new THREE.MeshBasicMaterial({ color: card.look.glow, toneMapped: false });
    for (const id of HEAD_GEAR) if (card.gear.includes(id)) rig.headGear.add(headGear(id, neon));
    if (visor) rig.modelHead.add(new Visor(visor).object);
    rig.pose({ dt: 0.016, mounted: false, crouch: 0, pitch: 0, sway: 0, airborne: false, phase: 0, walking: false, bob: 0 });
    scene.add(rig.group);
    const cam = new THREE.PerspectiveCamera(22, W / H, 0.1, 10);
    cam.position.set(0, 1.62, 1.75);
    cam.lookAt(0, 1.57, 0);
    r.render(scene, cam);
    return r.domElement.toDataURL('image/jpeg', 0.85);
  } catch {
    return null; // no WebGL left: the card without its photo
  } finally {
    r?.dispose();
    r?.forceContextLoss();
  }
}
/** The picture (made once for the same looks; the last few are kept). */
function photoOf(card: Pick<IdCard, 'look' | 'gear'>): Promise<string | null> {
  const key = `${encodeLook(card.look)}|${card.gear.join()}`;
  let p = photos.get(key);
  if (!p) {
    p = draw(card);
    photos.set(key, p);
    if (photos.size > 4) photos.delete(photos.keys().next().value!);
  }
  return p;
}

export const IdPhoto: React.FC<{ card: Pick<IdCard, 'look' | 'gear'> }> = ({ card }) => {
  const [src, setSrc] = useState<string | null>(null);
  const key = `${encodeLook(card.look)}|${card.gear.join()}`;
  useEffect(() => {
    let here = true;
    void photoOf(card).then((s) => here && setSrc(s));
    return () => {
      here = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return src
    ? <img src={src} alt="" className="w-full h-full object-cover" data-testid="id-photo" />
    : <div className="w-full h-full bg-slate-400/60" />;
};

/** The card, as wide as its place (its texts follow its width). */
export const IdCardView: React.FC<{ card: IdCard; name?: string | null; lang: SupportedLanguage }> = ({ card, name, lang }) => {
  const line = (label: string, value: string, id: string, big = false) => (
    <div className="min-w-0">
      <div className="uppercase text-cyan-900/70 font-bold" style={{ fontSize: '2.9cqw', letterSpacing: '0.08em' }}>{label}</div>
      <div className="font-black text-slate-900 truncate" style={{ fontSize: big ? '6cqw' : '5cqw', lineHeight: 1.15 }} data-testid={id}>{value}</div>
    </div>
  );
  return (
    <div className="w-full" style={{ containerType: 'inline-size' }} data-testid="id-card">
      <div className="relative overflow-hidden bg-gradient-to-br from-cyan-50 via-sky-100 to-cyan-200 shadow-2xl flex flex-col" style={{ aspectRatio: '1.586', borderRadius: '4cqw' }}>
        <div className="flex items-center justify-between bg-slate-900 text-white" style={{ padding: '2.2cqw 4cqw' }}>
          <span className="font-black tracking-widest" style={{ fontSize: '4.6cqw' }}>TENZA <span className="text-cyan-300">CITY</span></span>
          <span className="uppercase font-bold text-cyan-100" style={{ fontSize: '3.3cqw', letterSpacing: '0.06em' }}>{t('id_title', lang)}</span>
        </div>
        <div className="flex-1 min-h-0 flex" style={{ padding: '4cqw', gap: '4.5cqw' }}>
          <div className="h-full shrink-0 overflow-hidden border-2 border-white shadow" style={{ aspectRatio: '0.8', borderRadius: '2cqw' }}><IdPhoto card={card} /></div>
          <div className="flex-1 min-w-0 flex flex-col justify-between">
            {line(t('id_name', lang), name || t('id_nobody', lang), 'id-name', true)}
            {line(t('id_no', lang), card.no, 'id-no')}
            {line(t('id_made', lang), t('id_day', lang, { day: card.day }), 'id-day')}
          </div>
        </div>
        <div className="h-[2.2cqw] bg-gradient-to-r from-cyan-400 via-fuchsia-400 to-amber-300" aria-hidden />
      </div>
    </div>
  );
};
