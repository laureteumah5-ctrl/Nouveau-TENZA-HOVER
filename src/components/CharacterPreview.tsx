// Shop › Character: the rider (the pilot model) turning slowly on a small
// stand, in the colours chosen.
import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { PilotRig, loadPilot } from '../game/engine/PilotModel';
import type { CharacterLook } from '../data/character';

export const CharacterPreview: React.FC<{ look: CharacterLook }> = ({ look }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rigRef = useRef<PilotRig | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return; // no WebGL here: the colour chips still work
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    camera.position.set(0, 1.15, 5.6);
    camera.lookAt(0, 0.95, 0);
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e1b16, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 3);
    const rim = new THREE.DirectionalLight(0x67e8f9, 1.4);
    rim.position.set(-2.5, 2, -2.5);
    scene.add(key, rim);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.06, 40), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.7 }));
    stand.position.y = -0.03;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.012, 8, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false }));
    scene.add(stand, ring);
    const turn = new THREE.Group();
    scene.add(turn);
    let disposed = false;
    void loadPilot().then((t) => {
      if (!t || disposed) return;
      const rig = new PilotRig(t, false);
      rig.setLook(lookRef.current);
      turn.add(rig.group);
      rigRef.current = rig;
    });
    const resize = () => {
      const w = canvas.clientWidth || 300, h = canvas.clientHeight || 360;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    let raf = 0, last = performance.now(), time = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;
      turn.rotation.y = Math.sin(time * 0.45) * 0.9;
      rigRef.current?.pose({ dt, mounted: false, crouch: 0, pitch: 0, sway: 0, airborne: false, phase: 0, walking: false, bob: 0 });
      renderer.render(scene, camera);
    };
    loop();
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    rigRef.current?.setLook(look);
  }, [look]);

  return <canvas ref={canvasRef} className="w-full h-full block" aria-hidden />;
};
