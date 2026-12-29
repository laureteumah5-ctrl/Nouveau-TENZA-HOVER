// The TENZA app's big 3D view of the board: the same model as in the game
// (BoardMesh), floating and turning slowly over a lit pedestal with a soft
// shadow. Drag (finger, mouse, touchpad) turns it, pinch / wheel zooms (within
// bounds), a double tap brings back the three-quarter front view, and the
// turning starts again after 4 s untouched. In the garage a horizontal swipe
// goes to the next board owned. Updated live: LED colour, pattern, thruster
// glow, headlights, switched off = grey LEDs.
// Its own small WebGL renderer (alpha, antialiasing except in a light quality,
// pixel ratio ≤ 1.5, 1 on touch screens), created with the app, paused when the
// phone or the app is hidden, freed when it closes. No WebGL (or the context
// lost): the shop's board card instead.
import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { HoverboardCustomization } from '../../../types';
import { BoardMesh, boardLook } from '../../../game/engine/BoardMesh';
import { HoverboardVisualCard } from '../../HoverboardVisualCard';

export interface BoardViewerProps {
  boardId: number;
  custom: HoverboardCustomization | null | undefined;
  powered: boolean;
  headlights: boolean;
  /** Drawn only while true (the phone and the app on screen). */
  active: boolean;
  /** Touch screen or light quality: pixel ratio 1, no antialiasing, 30 frames per second. */
  lowPerf: boolean;
  /** Garage: a horizontal swipe goes to the previous / next board. */
  onSwipe?: (dir: -1 | 1) => void;
  /** In a page that scrolls: the finger's vertical swipes and the wheel scroll the page. */
  inPage?: boolean;
  /** Shown until the board's own 3D file is read (and instead of the 3D view if it cannot be). */
  poster?: string;
  className?: string;
}

const IDLE_MS = 4000;
const HOME_YAW = 0.62;
const HOME_PITCH = 0.34;
/** Camera distance (fov 30°) keeping the turning board (2.3 m) and its pedestal in view: by the width, at least FIT_MIN. */
const FIT_K = 5.6, FIT_MIN = 4.1, LOOK_Y = 0.12;
const ZOOM_MIN = 0.62, ZOOM_MAX = 1.7;

function radialTexture(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BoardViewer: React.FC<BoardViewerProps> = ({ boardId, custom, powered, headlights, active, lowPerf, onSwipe, inPage = false, poster, className }) => {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(!poster);
  // What the render loop reads (no React render per frame)
  const live = useRef({ boardId, custom, powered, headlights, active, onSwipe });
  live.current = { boardId, custom, powered, headlights, active, onSwipe };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: !lowPerf, powerPreference: 'low-power' });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(lowPerf ? 1 : 1.5, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = inPage ? 'pan-y' : 'none';
    renderer.domElement.dataset.testid = 'board-viewer-canvas';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.add(new THREE.HemisphereLight(0xbfe9ff, 0x0b1220, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(2.5, 4, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x22d3ee, 1.2);
    rim.position.set(-3, 1.5, -2.5);
    scene.add(rim);
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);

    // Pedestal: a dark disc, its lit ring and the glow on the floor; the soft shadow of the board
    const pedestal = new THREE.Group();
    const discMat = new THREE.MeshStandardMaterial({ color: 0x0b1220, metalness: 0.8, roughness: 0.35 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.08, 0.14, 48), discMat);
    disc.position.y = -0.07;
    pedestal.add(disc);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.022, 8, 64).rotateX(Math.PI / 2), ringMat);
    pedestal.add(ring);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.014, 8, 48).rotateX(Math.PI / 2), ringMat);
    innerRing.position.y = 0.002;
    pedestal.add(innerRing);
    const glowTex = radialTexture('rgba(34,211,238,0.55)', 'rgba(34,211,238,0)');
    const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, color: 0x22d3ee, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8).rotateX(-Math.PI / 2), glowMat);
    glow.position.y = -0.13;
    pedestal.add(glow);
    const shadowTex = radialTexture('rgba(0,0,0,0.65)', 'rgba(0,0,0,0)');
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.9).rotateX(-Math.PI / 2), shadowMat);
    shadow.position.y = 0.006;
    pedestal.add(shadow);
    scene.add(pedestal);

    // The board, its holder (yaw), the headlight beams
    const holder = new THREE.Group();
    scene.add(holder);
    let mesh: BoardMesh | null = null;
    let meshId = -1;
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.4, 24, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 2.35), beamMat);
    const led = new THREE.Color();
    const offRing = new THREE.Color(0x334155), offGlow = new THREE.Color(0x0f172a);
    // (the look is worked out again only when the board or its customization changes: nothing allocated per frame)
    let look = boardLook(boardId, custom);
    let lookOf: { id: number; custom: HoverboardCustomization | null | undefined } = { id: boardId, custom };

    // View: yaw / pitch / zoom (1 = the board fills the view), eased toward their targets
    // (in a page: seen from higher up, the deck in full view)
    const homePitch = inPage ? 0.68 : HOME_PITCH, lookY = inPage ? 0.3 : LOOK_Y;
    const view = { yaw: HOME_YAW, pitch: homePitch, zoom: 1, tYaw: HOME_YAW, tPitch: homePitch, tZoom: 1 };
    let fit = 4;
    let lastTouch = -1e9;
    const pointers = new Map<number, { x: number; y: number; x0: number; t0: number }>();
    let pinch = 0;
    let lastTap = 0;

    const size = () => {
      const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = 30;
      camera.updateProjectionMatrix();
      // The distance at which the board and its pedestal fill the view, whatever its shape
      fit = Math.max(FIT_K / camera.aspect, FIT_MIN);
    };
    const ro = new ResizeObserver(size);
    ro.observe(el);
    size();

    const cv = renderer.domElement;
    const onDown = (e: PointerEvent) => {
      cv.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, t0: performance.now() });
      lastTouch = performance.now();
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
      e.stopPropagation();
    };
    const onMove = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      lastTouch = performance.now();
      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) view.tZoom = THREE.MathUtils.clamp(view.tZoom * (pinch / Math.max(1, d)), ZOOM_MIN, ZOOM_MAX);
        pinch = d;
        return;
      }
      // (the garage swipes from board to board: it does not turn the model by hand)
      if (live.current.onSwipe) return;
      view.tYaw -= dx * 0.012;
      view.tPitch = THREE.MathUtils.clamp(view.tPitch + dy * 0.006, 0.05, 1.1);
    };
    const onUp = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!p) return;
      const now = performance.now();
      const dx = e.clientX - p.x0;
      if (live.current.onSwipe && Math.abs(dx) > 50 && now - p.t0 < 700) {
        live.current.onSwipe(dx < 0 ? 1 : -1);
        return;
      }
      if (Math.abs(dx) < 6 && now - p.t0 < 250) {
        // double tap: back to the three-quarter front view
        if (now - lastTap < 320) {
          view.tYaw = HOME_YAW + Math.round((view.yaw - HOME_YAW) / (Math.PI * 2)) * Math.PI * 2;
          view.tPitch = homePitch;
          view.tZoom = 1;
          lastTap = 0;
        } else lastTap = now;
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      lastTouch = performance.now();
      view.tZoom = THREE.MathUtils.clamp(view.tZoom * (e.deltaY > 0 ? 1.08 : 1 / 1.08), ZOOM_MIN, ZOOM_MAX);
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
    if (!inPage) cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('webglcontextlost', onLost);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let time = 0;
    let shown = false;
    const frameMs = lowPerf ? 1000 / 30 : 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const L = live.current;
      if (!L.active || document.hidden) {
        last = now;
        return;
      }
      const dt = Math.min(0.1, (now - last) / 1000);
      acc += now - last;
      last = now;
      if (frameMs && acc < frameMs) return;
      acc = 0;
      time += dt;
      if (L.boardId !== meshId) {
        if (mesh) {
          holder.remove(mesh.group);
          mesh.dispose();
        }
        mesh = new BoardMesh(false);
        mesh.group.add(beam);
        holder.add(mesh.group);
        meshId = L.boardId;
      }
      if (lookOf.id !== L.boardId || lookOf.custom !== L.custom) {
        look = boardLook(L.boardId, L.custom);
        lookOf = { id: L.boardId, custom: L.custom };
      }
      led.set(look.led);
      mesh!.update({
        time, dt, boardId: L.boardId, bodyColor: look.bodyColor, bodyMetal: look.bodyMetal, bodyRough: look.bodyRough, decal: look.decal,
        ledColor: led, animatedLed: look.animatedLed, lowBattery: false, powered: L.powered, mounted: false, ragdoll: false,
        speed: L.powered ? 3 : 0, speedRatio: 0, overdrive: false, headlightOn: L.headlights, headlightColor: look.headlightColor,
        isUltimate: look.isUltimate, groundOffset: 0.55, yawRate: 0, glow: look.glow, gear: look.gear, dark: 0.5,
      });
      beam.visible = L.headlights && L.powered;
      beamMat.color.set(look.headlightColor);
      ringMat.color.copy(L.powered ? led : offRing);
      glowMat.color.copy(L.powered ? led : offGlow);
      // Floating, turning slowly by itself unless touched in the last 4 s
      if (now - lastTouch > IDLE_MS && !L.onSwipe) view.tYaw += dt * 0.35;
      const k = 1 - Math.exp(-dt * 8);
      view.yaw += (view.tYaw - view.yaw) * k;
      view.pitch += (view.tPitch - view.pitch) * k;
      view.zoom += (view.tZoom - view.zoom) * k;
      holder.position.y = 0.55 + Math.sin(time * 1.6) * 0.05;
      holder.rotation.y = view.yaw;
      shadow.scale.setScalar(1 - Math.sin(time * 1.6) * 0.04);
      const dist = fit * view.zoom;
      camera.position.set(0, lookY + Math.sin(view.pitch) * dist, Math.cos(view.pitch) * dist);
      camera.lookAt(0, lookY, 0);
      renderer.render(scene, camera);
      if (!shown && mesh!.showingPremium) {
        shown = true;
        setReady(true);
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      cv.removeEventListener('wheel', onWheel);
      cv.removeEventListener('webglcontextlost', onLost);
      if (mesh) mesh.dispose();
      [disc.geometry, ring.geometry, innerRing.geometry, glow.geometry, shadow.geometry, beam.geometry].forEach((g) => g.dispose());
      [discMat, ringMat, glowMat, shadowMat, beamMat].forEach((m) => m.dispose());
      glowTex.dispose();
      shadowTex.dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      cv.remove();
    };
  }, [lowPerf, inPage]);

  if (failed && poster) return <img src={poster} alt="" className={`object-cover w-full h-full ${className ?? ''}`} data-testid="board-viewer-poster" />;
  if (failed) {
    return (
      <div className={`flex items-center justify-center ${className ?? ""}`} data-testid="board-viewer-fallback">
        <HoverboardVisualCard modelId={boardId} className="w-full !p-3" />
      </div>
    );
  }
  return <div ref={host} className={className || 'relative w-full h-full'} data-testid="board-viewer">
    {poster && <img src={poster} alt="" className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-500 ${ready ? 'opacity-0' : ''}`} data-testid="board-viewer-poster" />}
  </div>;
};

export default BoardViewer;
