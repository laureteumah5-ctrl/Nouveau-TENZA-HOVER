import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GameState, HOVERBOARD_MODELS, CHARGER_MODELS } from '../types';
import { NPCS_LIST, NPCData } from '../data/npcs';
import { audioEngine } from '../utils/audio';
import { getEffectiveStats } from '../utils/stats';
import { lightingManager } from '../utils/lightingManager';
import { isPositionOnHighway, getHighwayS, getHighwayPointAtS } from '../utils/navigation';
import { t } from '../utils/i18n';
import { buildRealisticNYCCity, NYCBuildingCollider, NYCTreeCollider } from './nycCityBuilder';

interface Game3DProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  isPaused?: boolean;
  onOpenShop: () => void;
  onOpenMap: () => void;
  onOpenChallenges: () => void;
  onOpenDevHub: () => void;
  onOpenMusicPlayer: () => void;
}

export const Game3D: React.FC<Game3DProps> = ({
  gameState,
  setGameState,
  isPaused = false,
  onOpenShop,
  onOpenMap,
  onOpenChallenges,
  onOpenDevHub,
  onOpenMusicPlayer,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const nearestNpcRef = useRef<NPCData | null>(null);

  // References for Three.js objects
  const stateRef = useRef(gameState);
  stateRef.current = gameState;

  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;

  useEffect(() => {
    if (!containerRef.current) return;

    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;

    // --- 1. THREE.JS SCENE SETUP ---
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0a14);
    scene.fog = new THREE.FogExp2(0x0a0a14, 0.008);

    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 800);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.debug.checkShaderErrors = false;
    renderer.setSize(width, height);
    const initialPerf = stateRef.current.performanceMode || 'light';
    renderer.setPixelRatio(initialPerf === 'light' ? 1.0 : Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    // Clear existing container elements
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(renderer.domElement);

    // --- 2. LIGHTING & DAY/NIGHT SYSTEM ---
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const sunLight = new THREE.DirectionalLight(0xfff5ea, 1.2);
    sunLight.position.set(100, 150, 50);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 0.5;
    sunLight.shadow.camera.far = 400;
    const d = 120;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);

    const hemiLight = new THREE.HemisphereLight(0x88bbff, 0x223344, 0.5);
    scene.add(hemiLight);

    // --- 3. PROCEDURAL REALISTIC NYC CITY CREATION ---
    const CITY_SIZE = 1200; // 1200m x 1200m enlarged mega metropolis
    const BLOCK_SIZE = 60;
    const ROAD_WIDTH = 24;

    const chargingStations: THREE.Vector3[] = [
      new THREE.Vector3(30, 0, 30),       // Station Royale Central
      new THREE.Vector3(-150, 0, 210),   // Station Ouest Cyber
      new THREE.Vector3(270, 0, -150),   // Station Est Neo-Tokyo
      new THREE.Vector3(-270, 0, -270),  // Station Nord Horizon
      new THREE.Vector3(330, 0, 330),    // Station Sud-Est Stadium
      new THREE.Vector3(-330, 0, 270),   // Station Sud-Ouest Cyberport
      new THREE.Vector3(-90, 0, -330),   // Station Nord-Ouest Industrielle
      new THREE.Vector3(210, 0, -330),   // Station Nord-Est Hyperion
      new THREE.Vector3(-330, 0, -30),   // Station Ouest Park Expressway
      new THREE.Vector3(390, 0, -210),   // Station Est Galaxy Ring
      new THREE.Vector3(-390, 0, 390),   // Station Sud-Ouest Megacity
      new THREE.Vector3(30, 0, 450),      // Station Sud Boulevard
      new THREE.Vector3(30, 0, -450),     // Station Nord Skyway
      new THREE.Vector3(200, 0, 640),     // Station Autoroute Nord Tier 3 (640m)
      new THREE.Vector3(640, 0, 200),     // Station Autoroute Est Tier 3 (640m)
      new THREE.Vector3(-200, 0, -640),   // Station Autoroute Sud Tier 3 (-640m)
      new THREE.Vector3(-640, 0, -200),   // Station Autoroute Ouest Tier 3 (-640m)
    ];

    const TOTAL_ROAD_ORBS = 20;
    interface CollectibleOrb {
      mesh: THREE.Group;
      pos: THREE.Vector3;
      baseY: number;
      collected: boolean;
      color: number;
      rotSpeed: number;
    }
    const batteryCollectibles: CollectibleOrb[] = [];
    const pendingOrbRespawns: { timeLeft: number; count: number }[] = [];

    // Helper to generate a valid position right on the city roads or highway ring
    const getRandomRoadPosition = (): THREE.Vector3 => {
      const roadType = Math.random();
      if (roadType < 0.45) {
        // North-South City Avenue (x = -300..300 in steps of 60)
        const k = Math.floor(Math.random() * 11) - 5; // -5 to +5
        const avenueX = k * 60;
        const laneOffset = Math.random() > 0.5 ? 4.5 : -4.5;
        const z = (Math.random() * 580) - 290;
        return new THREE.Vector3(avenueX + laneOffset, 1.3, z);
      } else if (roadType < 0.9) {
        // East-West City Avenue (z = -300..300 in steps of 60)
        const k = Math.floor(Math.random() * 11) - 5; // -5 to +5
        const avenueZ = k * 60;
        const laneOffset = Math.random() > 0.5 ? 4.5 : -4.5;
        const x = (Math.random() * 580) - 290;
        return new THREE.Vector3(x, 1.3, avenueZ + laneOffset);
      } else {
        // Perimeter Highway Ring (R = 640m)
        const angle = Math.random() * Math.PI * 2;
        const laneOffset = (Math.random() - 0.5) * 16;
        const r = 640 + laneOffset;
        return new THREE.Vector3(Math.cos(angle) * r, 1.3, Math.sin(angle) * r);
      }
    };

    // Helper to create an aesthetically vibrant 3D glowing energy orb
    const createOrbMesh = (color: number): THREE.Group => {
      const orbGroup = new THREE.Group();

      // 1. Inner glowing plasma core
      const coreGeo = new THREE.OctahedronGeometry(0.55, 0);
      const coreMat = new THREE.MeshStandardMaterial({
        color: color,
        emissive: color,
        emissiveIntensity: 3.5,
        roughness: 0.1,
        metalness: 0.8,
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      orbGroup.add(coreMesh);

      // 2. Outer glowing spinning geometric wireframe / cage
      const cageGeo = new THREE.OctahedronGeometry(0.9, 1);
      const cageMat = new THREE.MeshBasicMaterial({
        color: color,
        wireframe: true,
        transparent: true,
        opacity: 0.85,
      });
      const cageMesh = new THREE.Mesh(cageGeo, cageMat);
      orbGroup.add(cageMesh);

      // 3. Orbital glowing energetic ring
      const ringGeo = new THREE.TorusGeometry(0.85, 0.05, 8, 24);
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: color,
        emissiveIntensity: 2.5,
        roughness: 0.2,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = Math.PI / 3;
      orbGroup.add(ringMesh);

      // 4. Point light for glowing road ambiance
      const orbLight = new THREE.PointLight(color, 2.5, 9);
      orbGroup.add(orbLight);

      return orbGroup;
    };

    const animatedStationElements: { holoMesh: THREE.Mesh; beamMesh: THREE.Mesh; groundRing: THREE.Mesh; light: THREE.PointLight; portalRing?: THREE.Mesh }[] = [];

    // Build Realistic New York City Layout (Skyscrapers, Brownstones, Water Tanks, Avenues, Crosswalks)
    const nycWorld = buildRealisticNYCCity(scene, chargingStations, CITY_SIZE, BLOCK_SIZE, ROAD_WIDTH);
    const cityGroup = nycWorld.cityGroup;
    const buildingColliders: NYCBuildingCollider[] = nycWorld.buildingColliders;
    const treeColliders: NYCTreeCollider[] = nycWorld.treeColliders;
    const steamParticles = nycWorld.steamParticles;
    const animatedCrownSpires = nycWorld.animatedCrownSpires;

    const highwayGroup = new THREE.Group();
    scene.add(highwayGroup);

    // --- 3D STREETLIGHTS GENERATION ALONG ROAD BORDERS (MANAGED BY LIGHTING MANAGER) ---
    lightingManager.clear();

    const createStreetlight = (posX: number, posZ: number, armDirX: number, armDirZ: number) => {
      lightingManager.registerStreetlight(posX, posZ, armDirX, armDirZ, cityGroup);
    };

    // Populate streetlights systematically along North-South and East-West road sidewalks
    for (let x = -480; x <= 480; x += BLOCK_SIZE) {
      for (let z = -450; z <= 450; z += 120) {
        createStreetlight(x - 12.5, z, 1, 0);       // West sidewalk -> Arm extends East toward road center
        createStreetlight(x + 12.5, z + 60, -1, 0); // East sidewalk -> Arm extends West toward road center
      }
    }

    for (let z = -480; z <= 480; z += BLOCK_SIZE) {
      for (let x = -450; x <= 450; x += 120) {
        createStreetlight(x, z - 12.5, 0, 1);       // South sidewalk -> Arm extends North toward road center
        createStreetlight(x + 60, z + 12.5, 0, -1); // North sidewalk -> Arm extends South toward road center
      }
    }

    // Add High-Visibility Charging Station Kiosks & Sky Light Beacons
    chargingStations.forEach((cPos, idx) => {
      const stationGroup = new THREE.Group();
      const isHighwayStation = Math.abs(cPos.x) >= 580 || Math.abs(cPos.z) >= 580;

      if (isHighwayStation) {
        // --- HIGHWAY TIER-3 HYPER-CHARGER (500 kW ULTRA-FAST PLASMA TERMINAL) ---
        // 1. BASE PLATFORM (Gold/Titanium Heavy Deck)
        const padGeo = new THREE.CylinderGeometry(5.2, 5.6, 0.45, 16);
        const padMat = new THREE.MeshStandardMaterial({ color: 0x181825, metalness: 0.95, roughness: 0.1 });
        const pad = new THREE.Mesh(padGeo, padMat);
        pad.position.y = 0.22;
        pad.receiveShadow = true;
        stationGroup.add(pad);

        // Neon Gold/Magenta LED Edge Band
        const edgeGeo = new THREE.TorusGeometry(5.4, 0.18, 16, 32);
        const edgeMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
        const edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);
        edgeMesh.rotation.x = Math.PI / 2;
        edgeMesh.position.y = 0.42;
        stationGroup.add(edgeMesh);

        // Dual Plasma Zone Charge Rings
        const groundRingGeo = new THREE.RingGeometry(2.4, 4.6, 32);
        const groundRingMat = new THREE.MeshBasicMaterial({ color: 0xec4899, side: THREE.DoubleSide, transparent: true, opacity: 0.75 });
        const groundRing = new THREE.Mesh(groundRingGeo, groundRingMat);
        groundRing.rotation.x = Math.PI / 2;
        groundRing.position.y = 0.45;
        stationGroup.add(groundRing);

        // 2. TALL GOLD/MAGENTA SKY LIGHT BEACON (Vertical light pillar extending 60m into the sky)
        const beamGeo = new THREE.CylinderGeometry(2.4, 3.2, 60, 16, 1, true);
        const beamMat = new THREE.MeshBasicMaterial({
          color: 0xec4899,
          transparent: true,
          opacity: 0.35,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const beamMesh = new THREE.Mesh(beamGeo, beamMat);
        beamMesh.position.y = 30.0;
        stationGroup.add(beamMesh);

        // Core Intense Gold Laser Beam Pillar
        const coreBeamGeo = new THREE.CylinderGeometry(0.8, 1.0, 60, 12, 1, true);
        const coreBeamMat = new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.75,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const coreBeam = new THREE.Mesh(coreBeamGeo, coreBeamMat);
        coreBeam.position.y = 30.0;
        stationGroup.add(coreBeam);

        // 3. TWIN TITANIUM T3 HYPER-CHARGING MONOLITH TOWERS
        [-2.4, 2.4].forEach((xOffset) => {
          const towerGeo = new THREE.BoxGeometry(1.2, 5.2, 1.2);
          const towerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.95, roughness: 0.1 });
          const tower = new THREE.Mesh(towerGeo, towerMat);
          tower.position.set(xOffset, 2.6, -1.6);
          tower.castShadow = true;
          stationGroup.add(tower);

          // Gold/Magenta 500kW Screen Display
          const screenGeo = new THREE.PlaneGeometry(1.0, 1.8);
          const screenMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
          const screen = new THREE.Mesh(screenGeo, screenMat);
          screen.position.set(xOffset, 3.0, -0.98);
          stationGroup.add(screen);

          // High-Voltage Plasma Cable Holster Glow Ring
          const cableGeo = new THREE.TorusGeometry(0.48, 0.12, 12, 16);
          const cableMat = new THREE.MeshBasicMaterial({ color: 0xec4899 });
          const cable = new THREE.Mesh(cableGeo, cableMat);
          cable.position.set(xOffset, 1.6, -0.97);
          stationGroup.add(cable);

          // Top Lightning Spire Rod
          const spireGeo = new THREE.CylinderGeometry(0.05, 0.1, 1.5, 8);
          const spireMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
          const spire = new THREE.Mesh(spireGeo, spireMat);
          spire.position.set(xOffset, 5.8, -1.6);
          stationGroup.add(spire);
        });

        // Overhead Heavy Marquee Frame & Banner Sign
        const archGeo = new THREE.BoxGeometry(6.6, 0.7, 1.6);
        const archMat = new THREE.MeshStandardMaterial({ color: 0x020617, metalness: 0.95 });
        const arch = new THREE.Mesh(archGeo, archMat);
        arch.position.set(0, 5.4, -1.6);
        arch.castShadow = true;
        stationGroup.add(arch);

        const signGeo = new THREE.BoxGeometry(6.0, 0.4, 0.12);
        const signMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
        const sign = new THREE.Mesh(signGeo, signMat);
        sign.position.set(0, 5.4, -0.78);
        stationGroup.add(sign);

        // 4. FLOATING 3D HOLOGRAM SYMBOL (Golden Plasma Star & Ring)
        const holoGroup = new THREE.Group();
        holoGroup.position.set(0, 7.8, 0);

        const holoGeo = new THREE.OctahedronGeometry(1.8);
        const holoMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true });
        const holoMesh = new THREE.Mesh(holoGeo, holoMat);
        holoGroup.add(holoMesh);

        const innerHoloGeo = new THREE.OctahedronGeometry(0.9);
        const innerHoloMat = new THREE.MeshBasicMaterial({ color: 0xec4899 });
        const innerHolo = new THREE.Mesh(innerHoloGeo, innerHoloMat);
        holoGroup.add(innerHolo);

        const ringHoloGeo = new THREE.TorusGeometry(2.2, 0.08, 12, 24);
        const ringHoloMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
        const ringHolo = new THREE.Mesh(ringHoloGeo, ringHoloMat);
        ringHolo.rotation.x = Math.PI / 3;
        holoGroup.add(ringHolo);

        stationGroup.add(holoGroup);

        // 5. INTENSE GOLD/MAGENTA NEON LIGHTING
        const pLight = new THREE.PointLight(0xf59e0b, 12, 35);
        pLight.position.set(0, 4.5, 0);
        stationGroup.add(pLight);

        stationGroup.position.copy(cPos);
        highwayGroup.add(stationGroup);

        animatedStationElements.push({
          holoMesh,
          beamMesh,
          groundRing,
          light: pLight,
        });
      } else {
        // --- STANDARD CITY CHARGING STATION ---
        // 1. BASE PLATFORM (Octagonal Heavy Deck)
        const padGeo = new THREE.CylinderGeometry(4.5, 4.8, 0.35, 16);
        const padMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.2 });
        const pad = new THREE.Mesh(padGeo, padMat);
        pad.position.y = 0.17;
        pad.receiveShadow = true;
        stationGroup.add(pad);

        // Neon LED Edge Band around base
        const edgeGeo = new THREE.TorusGeometry(4.6, 0.12, 16, 32);
        const edgeMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 });
        const edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);
        edgeMesh.rotation.x = Math.PI / 2;
        edgeMesh.position.y = 0.32;
        stationGroup.add(edgeMesh);

        // Inner Glowing Charge Zone Ground Ring
        const groundRingGeo = new THREE.RingGeometry(2.2, 4.0, 32);
        const groundRingMat = new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: 0.65 });
        const groundRing = new THREE.Mesh(groundRingGeo, groundRingMat);
        groundRing.rotation.x = Math.PI / 2;
        groundRing.position.y = 0.35;
        stationGroup.add(groundRing);

        // 2. TALL SKY LIGHT BEACON (Vertical light pillar extending 45m into the sky)
        const beamGeo = new THREE.CylinderGeometry(2.0, 2.8, 50, 16, 1, true);
        const beamMat = new THREE.MeshBasicMaterial({
          color: 0x06b6d4,
          transparent: true,
          opacity: 0.3,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const beamMesh = new THREE.Mesh(beamGeo, beamMat);
        beamMesh.position.y = 25.0;
        stationGroup.add(beamMesh);

        // Core Intense Light Pillar
        const coreBeamGeo = new THREE.CylinderGeometry(0.6, 0.8, 50, 12, 1, true);
        const coreBeamMat = new THREE.MeshBasicMaterial({
          color: 0xa5f3fc,
          transparent: true,
          opacity: 0.6,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const coreBeam = new THREE.Mesh(coreBeamGeo, coreBeamMat);
        coreBeam.position.y = 25.0;
        stationGroup.add(coreBeam);

        // 3. MAIN KIOSK ARCH & TWIN CHARGING TERMINALS
        [-2.0, 2.0].forEach((xOffset) => {
          const towerGeo = new THREE.BoxGeometry(1.0, 4.2, 1.0);
          const towerMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.2 });
          const tower = new THREE.Mesh(towerGeo, towerMat);
          tower.position.set(xOffset, 2.1, -1.4);
          tower.castShadow = true;
          stationGroup.add(tower);

          // Terminal Screen Display
          const screenGeo = new THREE.PlaneGeometry(0.8, 1.4);
          const screenMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
          const screen = new THREE.Mesh(screenGeo, screenMat);
          screen.position.set(xOffset, 2.5, -0.88);
          stationGroup.add(screen);

          // Cable Holster Glow Ring
          const cableGeo = new THREE.TorusGeometry(0.4, 0.09, 12, 16);
          const cableMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
          const cable = new THREE.Mesh(cableGeo, cableMat);
          cable.position.set(xOffset, 1.3, -0.87);
          stationGroup.add(cable);
        });

        // Overhead Futuristic Arch Frame
        const archGeo = new THREE.BoxGeometry(5.4, 0.5, 1.4);
        const archMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9 });
        const arch = new THREE.Mesh(archGeo, archMat);
        arch.position.set(0, 4.4, -1.4);
        arch.castShadow = true;
        stationGroup.add(arch);

        // Arch Neon Sign Strip
        const signGeo = new THREE.BoxGeometry(4.8, 0.3, 0.1);
        const signMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
        const sign = new THREE.Mesh(signGeo, signMat);
        sign.position.set(0, 4.4, -0.68);
        stationGroup.add(sign);

        // 4. FLOATING 3D HOLOGRAM SYMBOL (Lightning Octahedron Star)
        const holoGroup = new THREE.Group();
        holoGroup.position.set(0, 6.8, 0);

        const holoGeo = new THREE.OctahedronGeometry(1.5);
        const holoMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true });
        const holoMesh = new THREE.Mesh(holoGeo, holoMat);
        holoGroup.add(holoMesh);

        const innerHoloGeo = new THREE.OctahedronGeometry(0.75);
        const innerHoloMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
        const innerHolo = new THREE.Mesh(innerHoloGeo, innerHoloMat);
        holoGroup.add(innerHolo);

        stationGroup.add(holoGroup);

        // 5. INTENSE NEON LIGHTING
        const pLight = new THREE.PointLight(0x06b6d4, 8, 30);
        pLight.position.set(0, 4.0, 0);
        stationGroup.add(pLight);

        stationGroup.position.copy(cPos);
        cityGroup.add(stationGroup);

        animatedStationElements.push({
          holoMesh,
          beamMesh,
          groundRing,
          light: pLight,
        });
      }
    });

    // Initialize 20 Energy Orbs across the City & Highway Roads
    const ORB_COLORS = [0x00f0ff, 0xfacc15, 0xf43f5e, 0x10b981, 0xa855f7, 0x38bdf8];
    for (let i = 0; i < TOTAL_ROAD_ORBS; i++) {
      const color = ORB_COLORS[i % ORB_COLORS.length];
      const orbMesh = createOrbMesh(color);
      const orbPos = getRandomRoadPosition();
      orbMesh.position.copy(orbPos);
      cityGroup.add(orbMesh);

      batteryCollectibles.push({
        mesh: orbMesh,
        pos: orbPos,
        baseY: 1.3,
        collected: false,
        color,
        rotSpeed: 1.8 + (i % 5) * 0.4,
      });
    }

    // Rain Particles
    const rainCount = 1500;
    const rainGeo = new THREE.BufferGeometry();
    const rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount * 3; i += 3) {
      rainPositions[i] = (Math.random() - 0.5) * 200;
      rainPositions[i + 1] = Math.random() * 50;
      rainPositions[i + 2] = (Math.random() - 0.5) * 200;
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0x93c5fd,
      size: 0.25,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const rainParticles = new THREE.Points(rainGeo, rainMat);
    rainParticles.visible = false;
    scene.add(rainParticles);

    // --- 3D PERIMETER HIGHWAY RING ("AUTOROUTE PÉRIPHÉRIQUE") & OFF-RAMPS SYSTEM ---
    // The Highway surrounds the city at R = 640m with 4 straight legs, 4 curved corners & 4 off-ramps/entrances connecting to city avenues!

    const hwAsphaltMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.4, metalness: 0.5 });
    const hwBarrierMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.8 });
    const hwRailMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 2.8, roughness: 0.1 });

    // Helper for generating floating 3D overhead gantry text billboards
    const createGantryLabelSprite = (text: string, subtext: string, colorHex: string): THREE.Sprite => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.strokeStyle = colorHex;
        ctx.lineWidth = 6;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(12, 12, 488, 136, 20);
        else ctx.rect(12, 12, 488, 136);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = colorHex;
        ctx.font = 'black 24px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(text, 256, 54);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText(subtext, 256, 106);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.scale.set(7.5, 2.34, 1);
      return sprite;
    };    // 1. STRAIGHT HIGHWAY LEGS (North, East, South, West) at R = 640m (Width: 28m)
    const straightConfigs = [
      { name: 'North Leg', pos: [0, 0.02, 640], size: [1120, 28], isHoriz: true },
      { name: 'South Leg', pos: [0, 0.02, -640], size: [1120, 28], isHoriz: true },
      { name: 'East Leg', pos: [640, 0.02, 0], size: [28, 1120], isHoriz: false },
      { name: 'West Leg', pos: [-640, 0.02, 0], size: [28, 1120], isHoriz: false },
    ];

    straightConfigs.forEach((cfg) => {
      const geo = new THREE.PlaneGeometry(cfg.size[0], cfg.size[1]);
      const mesh = new THREE.Mesh(geo, hwAsphaltMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      mesh.receiveShadow = true;
      highwayGroup.add(mesh);

      // --- ROAD PAINT MARKINGS (Double Central Yellow & White Dashed Lanes) ---
      if (cfg.isHoriz) {
        // Double Yellow Line along Center Z = cfg.pos[2]
        [-0.3, 0.3].forEach((offsetZ) => {
          const yellowLineGeo = new THREE.PlaneGeometry(1120, 0.25);
          const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
          const yellowMesh = new THREE.Mesh(yellowLineGeo, yellowLineMat);
          yellowMesh.rotation.x = -Math.PI / 2;
          yellowMesh.position.set(0, 0.03, cfg.pos[2] + offsetZ);
          highwayGroup.add(yellowMesh);
        });

        // Dashed White Lane Lines at Z = cfg.pos[2] ± 7m (2 lanes in each direction)
        [-7, 7].forEach((laneZ) => {
          for (let dashX = -540; dashX <= 540; dashX += 20) {
            const dashGeo = new THREE.PlaneGeometry(10, 0.3);
            const dashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
            const dashMesh = new THREE.Mesh(dashGeo, dashMat);
            dashMesh.rotation.x = -Math.PI / 2;
            dashMesh.position.set(dashX, 0.03, cfg.pos[2] + laneZ);
            highwayGroup.add(dashMesh);
          }
        });
      } else {
        // Double Yellow Line along Center X = cfg.pos[0]
        [-0.3, 0.3].forEach((offsetX) => {
          const yellowLineGeo = new THREE.PlaneGeometry(0.25, 1120);
          const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
          const yellowMesh = new THREE.Mesh(yellowLineGeo, yellowLineMat);
          yellowMesh.rotation.x = -Math.PI / 2;
          yellowMesh.position.set(cfg.pos[0] + offsetX, 0.03, 0);
          highwayGroup.add(yellowMesh);
        });

        // Dashed White Lane Lines at X = cfg.pos[0] ± 7m
        [-7, 7].forEach((laneX) => {
          for (let dashZ = -540; dashZ <= 540; dashZ += 20) {
            const dashGeo = new THREE.PlaneGeometry(0.3, 10);
            const dashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
            const dashMesh = new THREE.Mesh(dashGeo, dashMat);
            dashMesh.rotation.x = -Math.PI / 2;
            dashMesh.position.set(cfg.pos[0] + laneX, 0.03, dashZ);
            highwayGroup.add(dashMesh);
          }
        });
      }
    });

    // 2. 4 CURVED HIGHWAY CORNERS (Virages d'angle à R = 80m connecting straight legs)
    const cornerCenters = [
      { cx: 560, cz: 560, startAng: 0, endAng: Math.PI / 2 },          // NE Corner
      { cx: 560, cz: -560, startAng: -Math.PI / 2, endAng: 0 },         // SE Corner
      { cx: -560, cz: -560, startAng: Math.PI, endAng: 1.5 * Math.PI }, // SW Corner (Correct +PI/2 continuous arc)
      { cx: -560, cz: 560, startAng: Math.PI / 2, endAng: Math.PI },   // NW Corner
    ];

    cornerCenters.forEach((c) => {
      const innerR = 66;
      const outerR = 94;
      const segments = 48;
      const ringGeo = new THREE.RingGeometry(innerR, outerR, segments, 1, c.startAng, c.endAng - c.startAng);
      const ringMesh = new THREE.Mesh(ringGeo, hwAsphaltMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.set(c.cx, 0.025, c.cz);
      ringMesh.receiveShadow = true;
      highwayGroup.add(ringMesh);

      // --- CORNER ROAD MARKINGS (Tangential Curved Lines: Short, Straight, Aligned with Curve) ---
      const curveCenterR = 80;
      for (let i = 0; i < segments; i++) {
        const t = c.startAng + (i / segments) * (c.endAng - c.startAng);
        const nextT = c.startAng + ((i + 1) / segments) * (c.endAng - c.startAng);
        const midT = (t + nextT) / 2;
        
        // Double Yellow Center Line along curve R = 80m (short straight segments tangential to curve)
        [-0.3, 0.3].forEach((offsetR) => {
          const lx = c.cx + Math.cos(midT) * (curveCenterR + offsetR);
          const lz = c.cz + Math.sin(midT) * (curveCenterR + offsetR);
          const yDashGeo = new THREE.BoxGeometry(0.25, 0.04, 2.4);
          const yDashMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
          const yDashMesh = new THREE.Mesh(yDashGeo, yDashMat);
          yDashMesh.position.set(lx, 0.035, lz);
          yDashMesh.rotation.y = -midT;
          highwayGroup.add(yDashMesh);
        });

        // Dashed White Lane Dividers at R = 74m and R = 86m (every 2nd segment, short & curved tangent)
        if (i % 2 === 0) {
          [-6, 6].forEach((laneOffset) => {
            const lx = c.cx + Math.cos(midT) * (curveCenterR + laneOffset);
            const lz = c.cz + Math.sin(midT) * (curveCenterR + laneOffset);
            const wDashGeo = new THREE.BoxGeometry(0.28, 0.04, 2.0);
            const wDashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
            const wDashMesh = new THREE.Mesh(wDashGeo, wDashMat);
            wDashMesh.position.set(lx, 0.035, lz);
            wDashMesh.rotation.y = -midT;
            highwayGroup.add(wDashMesh);
          });
        }
      }

      // Outer and Inner Glowing Safety Rails along curve (Smooth Continuous Loop)
      for (let i = 0; i <= segments; i++) {
        const t = c.startAng + (i / segments) * (c.endAng - c.startAng);
        // Outer Rail at R = 94m
        const rxOut = c.cx + Math.cos(t) * 94;
        const rzOut = c.cz + Math.sin(t) * 94;
        const pGeo = new THREE.BoxGeometry(1.2, 1.4, 1.2);
        const pMeshOut = new THREE.Mesh(pGeo, hwRailMat);
        pMeshOut.position.set(rxOut, 0.7, rzOut);
        highwayGroup.add(pMeshOut);

        // Inner Rail at R = 66m
        const rxIn = c.cx + Math.cos(t) * 66;
        const rzIn = c.cz + Math.sin(t) * 66;
        const pMeshIn = new THREE.Mesh(pGeo, hwRailMat);
        pMeshIn.position.set(rxIn, 0.7, rzIn);
        highwayGroup.add(pMeshIn);
      }
    });

    // 3. 4 OFF-RAMPS & ON-RAMPS (Sorties & Entrées vers les 4 avenues de la ville)
    const rampConfigs = [
      { name: 'SORTIE VILLE NORD', start: [0, 640], end: [0, 540], signCol: '#22c55e', avenue: 'Avenue du Nord' },
      { name: 'SORTIE VILLE EST', start: [640, 0], end: [540, 0], signCol: '#22c55e', avenue: 'Avenue de l\'Est' },
      { name: 'SORTIE VILLE SUD', start: [0, -640], end: [0, -540], signCol: '#22c55e', avenue: 'Avenue du Sud' },
      { name: 'SORTIE VILLE OUEST', start: [-640, 0], end: [-540, 0], signCol: '#22c55e', avenue: 'Avenue de l\'Ouest' },
    ];

    rampConfigs.forEach((ramp) => {
      const isVert = Math.abs(ramp.start[0] - ramp.end[0]) < 1;
      const length = 100;
      const rGeo = isVert ? new THREE.PlaneGeometry(24, length) : new THREE.PlaneGeometry(length, 24);
      const rMesh = new THREE.Mesh(rGeo, hwAsphaltMat);
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.set(
        (ramp.start[0] + ramp.end[0]) / 2,
        0.025,
        (ramp.start[1] + ramp.end[1]) / 2
      );
      rMesh.receiveShadow = true;
      highwayGroup.add(rMesh);

      // Ramp Side Guardrails (along ramp connector)
      if (isVert) {
        [-12.2, 12.2].forEach((xOffset) => {
          const sideGeo = new THREE.BoxGeometry(0.6, 1.0, length);
          const sideMesh = new THREE.Mesh(sideGeo, hwBarrierMat);
          sideMesh.position.set(xOffset, 0.5, (ramp.start[1] + ramp.end[1]) / 2);
          highwayGroup.add(sideMesh);
        });
      } else {
        [-12.2, 12.2].forEach((zOffset) => {
          const sideGeo = new THREE.BoxGeometry(length, 1.0, 0.6);
          const sideMesh = new THREE.Mesh(sideGeo, hwBarrierMat);
          sideMesh.position.set((ramp.start[0] + ramp.end[0]) / 2, 0.5, zOffset);
          highwayGroup.add(sideMesh);
        });
      }

      // Overhead Sign Gantry over Exit
      const gantryGroup = new THREE.Group();
      gantryGroup.position.set(ramp.start[0], 0, ramp.start[1]);

      const archGeo = new THREE.BoxGeometry(36, 0.8, 0.8);
      const archMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8 });
      const archMesh = new THREE.Mesh(archGeo, archMat);
      archMesh.position.set(0, 8.5, 0);
      if (!isVert) archMesh.rotation.y = Math.PI / 2;
      gantryGroup.add(archMesh);

      const sprite = createGantryLabelSprite(`🟢 ${ramp.name}`, `EXIT ➔ ${ramp.avenue}`, ramp.signCol);
      sprite.position.set(0, 10.8, 0);
      gantryGroup.add(sprite);

      highwayGroup.add(gantryGroup);
    });

    // 4. CENTRAL MEDIAN JERSEY BARRIER & INNER/OUTER GUARDRAILS WITH RAMP OPENING GAPS
    const RAMP_GAP = 22; // 44m opening gap (-22m to +22m) at ramp centers so exit is 100% unblocked!

    // A) Central Median Barriers at R = 640m (Height: 1.2m)
    const createMedianSegment = (xCenter: number, zCenter: number, length: number, isHoriz: boolean) => {
      const bGeo = isHoriz ? new THREE.BoxGeometry(length, 1.2, 0.8) : new THREE.BoxGeometry(0.8, 1.2, length);
      const bMesh = new THREE.Mesh(bGeo, hwBarrierMat);
      bMesh.position.set(xCenter, 0.6, zCenter);
      highwayGroup.add(bMesh);

      const rGeo = isHoriz ? new THREE.BoxGeometry(length, 0.4, 0.4) : new THREE.BoxGeometry(0.4, 0.4, length);
      const rMesh = new THREE.Mesh(rGeo, hwRailMat);
      rMesh.position.set(xCenter, 1.4, zCenter);
      highwayGroup.add(rMesh);
    };

    // North & South Medians (Z = ±640m, split into 2 segments: -540..-22 and 22..540)
    [-640, 640].forEach((zVal) => {
      createMedianSegment(-281, zVal, 518, true); // Left segment
      createMedianSegment(281, zVal, 518, true);  // Right segment
    });
    // East & West Medians (X = ±640m, split into 2 segments: -540..-22 and 22..540)
    [-640, 640].forEach((xVal) => {
      createMedianSegment(xVal, -281, 518, false); // Bottom segment
      createMedianSegment(xVal, 281, 518, false);  // Top segment
    });

    // B) Inner Guardrails at R = 626m (With 44m gaps at ramps)
    const createInnerSegment = (xCenter: number, zCenter: number, length: number, isHoriz: boolean) => {
      const bGeo = isHoriz ? new THREE.BoxGeometry(length, 1.0, 0.6) : new THREE.BoxGeometry(0.6, 1.0, length);
      const bMesh = new THREE.Mesh(bGeo, hwBarrierMat);
      bMesh.position.set(xCenter, 0.5, zCenter);
      highwayGroup.add(bMesh);
    };

    [-626, 626].forEach((zVal) => {
      createInnerSegment(-281, zVal, 518, true);
      createInnerSegment(281, zVal, 518, true);
    });
    [-626, 626].forEach((xVal) => {
      createInnerSegment(xVal, -281, 518, false);
      createInnerSegment(xVal, 281, 518, false);
    });

    // C) Outer Guardrails at R = 654m (Continuous straight legs connecting seamlessly to corners)
    const outerRadius = 654;
    [-outerRadius, outerRadius].forEach((posVal) => {
      const bGeoH = new THREE.BoxGeometry(1120, 1.2, 0.8);
      const bMeshNorth = new THREE.Mesh(bGeoH, hwBarrierMat);
      bMeshNorth.position.set(0, 0.6, posVal);
      highwayGroup.add(bMeshNorth);

      const rGeoH = new THREE.BoxGeometry(1120, 0.4, 0.4);
      const rMeshNorth = new THREE.Mesh(rGeoH, hwRailMat);
      rMeshNorth.position.set(0, 1.4, posVal);
      highwayGroup.add(rMeshNorth);

      const bGeoV = new THREE.BoxGeometry(0.8, 1.2, 1120);
      const bMeshEast = new THREE.Mesh(bGeoV, hwBarrierMat);
      bMeshEast.position.set(posVal, 0.6, 0);
      highwayGroup.add(bMeshEast);

      const rGeoV = new THREE.BoxGeometry(0.4, 0.4, 1120);
      const rMeshEast = new THREE.Mesh(rGeoV, hwRailMat);
      rMeshEast.position.set(posVal, 1.4, 0);
      highwayGroup.add(rMeshEast);
    });

    // D) Highway Streetlights (Lampadaires) Mounted along Central Median
    const lightPoleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.9, roughness: 0.2 });
    const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const addHighwayLightPole = (px: number, pz: number, isHoriz: boolean) => {
      const poleGroup = new THREE.Group();
      poleGroup.position.set(px, 0, pz);

      const poleGeo = new THREE.CylinderGeometry(0.2, 0.35, 10, 12);
      const poleMesh = new THREE.Mesh(poleGeo, lightPoleMat);
      poleMesh.position.y = 5.0;
      poleGroup.add(poleMesh);

      // Dual Crossbar Luminaire
      const barGeo = isHoriz ? new THREE.BoxGeometry(0.2, 0.2, 4.0) : new THREE.BoxGeometry(4.0, 0.2, 0.2);
      const barMesh = new THREE.Mesh(barGeo, lightPoleMat);
      barMesh.position.y = 9.8;
      poleGroup.add(barMesh);

      // Ultra-efficient Emissive Neon Fixtures (no heavy WebGL point light overhead, crisp performance)
      const glowGeo = isHoriz ? new THREE.BoxGeometry(0.3, 0.15, 3.8) : new THREE.BoxGeometry(3.8, 0.15, 0.3);
      const glowMesh = new THREE.Mesh(glowGeo, lampGlowMat);
      glowMesh.position.y = 9.68;
      poleGroup.add(glowMesh);

      highwayGroup.add(poleGroup);
    };

    [-640, 640].forEach((zVal) => {
      for (let xStep = -500; xStep <= 500; xStep += 100) {
        if (Math.abs(xStep) > RAMP_GAP) {
          addHighwayLightPole(xStep, zVal, true);
        }
      }
    });
    [-640, 640].forEach((xVal) => {
      for (let zStep = -500; zStep <= 500; zStep += 100) {
        if (Math.abs(zStep) > RAMP_GAP) {
          addHighwayLightPole(xVal, zStep, false);
        }
      }
    });

    // Highway Loop General Overhead Gantries
    [
      { x: 300, z: 640 }, { x: -300, z: 640 },
      { x: 640, z: 300 }, { x: 640, z: -300 },
      { x: 300, z: -640 }, { x: -300, z: -640 },
      { x: -640, z: 300 }, { x: -640, z: -300 }
    ].forEach((gPos) => {
      const gantryGroup = new THREE.Group();
      gantryGroup.position.set(gPos.x, 0, gPos.z);
      const isNorthSouth = Math.abs(gPos.z) === 640;

      const archGeo = new THREE.BoxGeometry(32, 0.8, 0.8);
      const archMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8 });
      const archMesh = new THREE.Mesh(archGeo, archMat);
      archMesh.position.set(0, 8.5, 0);
      if (!isNorthSouth) archMesh.rotation.y = Math.PI / 2;
      gantryGroup.add(archMesh);

      const sprite = createGantryLabelSprite('⚡ AUTOROUTE PÉRIPHÉRIQUE 500 KM/H', 'BOUCLE CONTINU AUTOUR DE LA VILLE', '#38bdf8');
      sprite.position.set(0, 10.8, 0);
      gantryGroup.add(sprite);

      highwayGroup.add(gantryGroup);
    });

    // Helper for generating floating 3D text billboards for NPCs
    const createNpcNameSprite = (name: string, badge: string, color: string): THREE.Sprite => {
      const canvas = document.createElement('canvas');
      canvas.width = 384;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = 'rgba(10, 15, 26, 0.88)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;

        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(10, 10, 364, 108, 16);
        } else {
          ctx.rect(10, 10, 364, 108);
        }
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`PNJ • ${badge.toUpperCase()}`, 192, 44);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText(name, 192, 88);
      }

      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.scale.set(5.0, 1.66, 1);
      return sprite;
    };

    // Helper for generating interactive 'PRESS [E] TO TALK' 3D prompt billboard
    const createNpcTalkPromptSprite = (color: string): THREE.Sprite => {
      const canvas = document.createElement('canvas');
      canvas.width = 384;
      canvas.height = 110;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;

        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(10, 10, 364, 90, 20);
        } else {
          ctx.rect(10, 10, 364, 90);
        }
        ctx.fill();
        ctx.stroke();

        // Keycap [E] icon
        ctx.fillStyle = color;
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(24, 22, 60, 66, 12);
        } else {
          ctx.rect(24, 22, 60, 66);
        }
        ctx.fill();

        ctx.fillStyle = '#0f172a';
        ctx.font = 'black 38px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('E', 54, 68);

        // Action label
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 26px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('APPUYER POUR PARLER', 100, 63);
      }

      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.scale.set(4.2, 1.2, 1);
      sprite.visible = false; // Hidden until player comes close
      return sprite;
    };

    // --- 3B. 3D NPCS GENERATION (HIGH VISIBILITY BEACONS & WAYPOINTS) ---
    const animatedNpcs: {
      npc: NPCData;
      group: THREE.Group;
      headBadge: THREE.Mesh;
      lightBeam: THREE.Mesh;
      groundRing: THREE.Mesh;
      talkPromptSprite: THREE.Sprite;
    }[] = [];

    NPCS_LIST.forEach((npc) => {
      const npcGroup = new THREE.Group();
      npcGroup.position.set(npc.position.x, 0.4, npc.position.z);
      npcGroup.scale.set(1.25, 1.25, 1.25); // Enlarge slightly for immediate visual impact

      // 1. NPC Hoverboard
      const nBoardGeo = new THREE.BoxGeometry(0.9, 0.12, 2.1);
      const nBoardMat = new THREE.MeshStandardMaterial({ color: 0x12131a, roughness: 0.3, metalness: 0.8 });
      const nBoard = new THREE.Mesh(nBoardGeo, nBoardMat);
      nBoard.position.y = 0.2;
      nBoard.castShadow = true;
      npcGroup.add(nBoard);

      const nRimGeo = new THREE.BoxGeometry(0.94, 0.04, 2.14);
      const nRimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(npc.avatarColor) });
      const nRim = new THREE.Mesh(nRimGeo, nRimMat);
      nRim.position.y = 0.18;
      npcGroup.add(nRim);

      // 2. NPC Body Structure
      const npcOutfitMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 });
      const npcArmorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8 });
      const npcVisorMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(npc.avatarColor) });

      // Legs
      const leg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.8), npcOutfitMat);
      leg1.position.set(-0.2, 0.6, -0.2);
      npcGroup.add(leg1);

      const leg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.8), npcOutfitMat);
      leg2.position.set(0.2, 0.6, 0.2);
      npcGroup.add(leg2);

      // Torso
      const torsoMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.3), npcArmorMat);
      torsoMesh.position.set(0, 1.25, 0);
      torsoMesh.castShadow = true;
      npcGroup.add(torsoMesh);

      // Emblem
      const emblemMesh = new THREE.Mesh(new THREE.CircleGeometry(0.12, 6), npcVisorMat);
      emblemMesh.position.set(0, 1.35, 0.16);
      npcGroup.add(emblemMesh);

      // Helmet & Visor
      const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), npcArmorMat);
      headMesh.position.set(0, 1.8, 0);
      npcGroup.add(headMesh);

      const visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.18), npcVisorMat);
      visorMesh.position.set(0, 1.82, 0.1);
      npcGroup.add(visorMesh);

      // 3. Vertical Holographic Light Pillar / Beacon (25 Meters Tall into the sky)
      const beamGeo = new THREE.CylinderGeometry(0.6, 1.2, 25, 16, 1, true);
      const beamMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(npc.avatarColor),
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const lightBeam = new THREE.Mesh(beamGeo, beamMat);
      lightBeam.position.y = 12.5;
      npcGroup.add(lightBeam);

      // Ground Projection Ring
      const ringGeo = new THREE.RingGeometry(1.2, 1.8, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(npc.avatarColor),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
      });
      const groundRing = new THREE.Mesh(ringGeo, ringMat);
      groundRing.rotation.x = Math.PI / 2;
      groundRing.position.y = 0.05;
      npcGroup.add(groundRing);

      // 4. Overhead Holographic Badge & Light
      const badgeGroup = new THREE.Group();
      badgeGroup.position.set(0, 2.7, 0);

      const badgeGeo = new THREE.OctahedronGeometry(0.45);
      const badgeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(npc.avatarColor), wireframe: true });
      const headBadge = new THREE.Mesh(badgeGeo, badgeMat);
      badgeGroup.add(headBadge);

      const nLight = new THREE.PointLight(new THREE.Color(npc.avatarColor), 4, 16);
      nLight.position.set(0, 2.4, 0);
      badgeGroup.add(nLight);

      // Floating 3D Text Name Banner Sprite
      const nameSprite = createNpcNameSprite(npc.name, npc.badge, npc.avatarColor);
      nameSprite.position.set(0, 3.4, 0);
      npcGroup.add(nameSprite);

      // Interactive 3D 'Press E to Talk' Prompt Billboard
      const talkPromptSprite = createNpcTalkPromptSprite(npc.avatarColor);
      talkPromptSprite.position.set(0, 4.4, 0);
      npcGroup.add(talkPromptSprite);

      npcGroup.add(badgeGroup);
      scene.add(npcGroup);

      animatedNpcs.push({ npc, group: npcGroup, headBadge, lightBeam, groundRing, talkPromptSprite });
    });

    // --- 3B-2. REALISTIC NYC CITY VEHICLES & TRAFFIC SIMULATION ---
    interface TrafficVehicleState {
      id: number;
      vehicleType: 'taxi' | 'police' | 'sedan' | 'suv' | 'van';
      group: THREE.Group;
      headlightMeshes: THREE.Mesh[];
      brakeLightMeshes: THREE.Mesh[];
      roofLightMesh?: THREE.Mesh;
      honkSprite: THREE.Sprite;
      x: number;
      z: number;
      rotation: number;
      speed: number;
      targetSpeed: number;
      lastIntersectionKey: string;
      isHonking: boolean;
      honkTimerSec: number;
      bodyColorHex: number;
    }

    const trafficNpcList: TrafficVehicleState[] = [];

    // Strictly spawn vehicles in the urban city grid (-360m to +360m, 60m grid spacing)
    const CITY_URBAN_MAX = 360;
    const getRandomCitySpawnRightLane = () => {
      const gridSteps = 6; // -360m to +360m
      const ix = (Math.floor(Math.random() * (gridSteps * 2 + 1)) - gridSteps) * 60;
      const iz = (Math.floor(Math.random() * (gridSteps * 2 + 1)) - gridSteps) * 60;
      const cardinals = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
      const heading = cardinals[Math.floor(Math.random() * 4)];
      
      // Right-hand lane offset (+3.8m to the right side of road center)
      const spawnX = ix + Math.cos(heading) * 3.8;
      const spawnZ = iz - Math.sin(heading) * 3.8;

      return {
        x: spawnX,
        z: spawnZ,
        heading,
        intersectionKey: `${ix}_${iz}`,
      };
    };

    // Shared CanvasTexture for Horn Badge to eliminate texture upload latency
    const sharedHonkCanvas = document.createElement('canvas');
    sharedHonkCanvas.width = 320;
    sharedHonkCanvas.height = 120;
    const honkCtx = sharedHonkCanvas.getContext('2d');
    if (honkCtx) {
      honkCtx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      honkCtx.beginPath();
      honkCtx.roundRect(10, 10, 300, 100, 20);
      honkCtx.fill();

      honkCtx.strokeStyle = '#f59e0b';
      honkCtx.lineWidth = 6;
      honkCtx.stroke();

      honkCtx.fillStyle = '#fbbf24';
      honkCtx.font = 'bold 34px sans-serif';
      honkCtx.textAlign = 'center';
      honkCtx.fillText('📢 KLAXON ! (5s)', 160, 56);

      honkCtx.fillStyle = '#ffffff';
      honkCtx.font = 'bold 20px sans-serif';
      honkCtx.fillText('0 Dégât • Choc Véhicule', 160, 92);
    }
    const sharedHonkTexture = new THREE.CanvasTexture(sharedHonkCanvas);
    sharedHonkTexture.minFilter = THREE.LinearFilter;
    const sharedHonkSpriteMat = new THREE.SpriteMaterial({ map: sharedHonkTexture, transparent: true, depthTest: false });

    const createHonkSprite = () => {
      const sprite = new THREE.Sprite(sharedHonkSpriteMat);
      sprite.scale.set(4.5, 1.7, 1);
      sprite.position.set(0, 3.2, 0);
      sprite.visible = false;
      return sprite;
    };

    const createCityVehicleMesh = (vehicleType: 'taxi' | 'police' | 'sedan' | 'suv' | 'van', bodyColorHex: number) => {
      const group = new THREE.Group();
      const headlightMeshes: THREE.Mesh[] = [];
      const brakeLightMeshes: THREE.Mesh[] = [];
      let roofLightMesh: THREE.Mesh | undefined;

      // Common Materials
      const bodyMat = new THREE.MeshStandardMaterial({
        color: bodyColorHex,
        roughness: 0.25,
        metalness: vehicleType === 'police' || vehicleType === 'taxi' ? 0.3 : 0.7,
      });
      const blackTrimMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.8 });
      const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.1 });
      const windowMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.9 });
      const wheelRubberMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 });
      const wheelRimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.2 });
      const headlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const brakeLightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

      // 1. Lower Chassis
      const length = vehicleType === 'van' ? 5.2 : vehicleType === 'suv' ? 4.8 : 4.4;
      const width = vehicleType === 'van' ? 2.2 : 2.0;
      const height = vehicleType === 'van' ? 1.2 : 0.7;

      const chassisGeo = new THREE.BoxGeometry(width, height, length);
      const chassis = new THREE.Mesh(chassisGeo, bodyMat);
      chassis.position.y = 0.55 + height / 2;
      chassis.castShadow = true;
      group.add(chassis);

      // 2. Cabin / Roof
      const cabinHeight = vehicleType === 'van' ? 1.1 : 0.65;
      const cabinLength = vehicleType === 'van' ? 3.4 : 2.4;
      const cabinWidth = width * 0.88;

      const cabinGeo = new THREE.BoxGeometry(cabinWidth, cabinHeight, cabinLength);
      const cabin = new THREE.Mesh(cabinGeo, windowMat);
      cabin.position.set(0, chassis.position.y + height / 2 + cabinHeight / 2 - 0.05, vehicleType === 'van' ? -0.2 : -0.2);
      group.add(cabin);

      // Roof Cover Plate
      const roofGeo = new THREE.BoxGeometry(cabinWidth + 0.02, 0.08, cabinLength + 0.02);
      const roof = new THREE.Mesh(roofGeo, bodyMat);
      roof.position.set(0, cabin.position.y + cabinHeight / 2 + 0.04, cabin.position.z);
      group.add(roof);

      // 3. Four Wheels
      const wheelRadius = 0.38;
      const wheelWidth = 0.26;
      const wheelGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 16);
      wheelGeo.rotateZ(Math.PI / 2);

      const rimGeo = new THREE.CylinderGeometry(wheelRadius * 0.6, wheelRadius * 0.6, wheelWidth + 0.02, 12);
      rimGeo.rotateZ(Math.PI / 2);

      const wheelX = width / 2;
      const wheelZOffset = length * 0.32;
      const wheelY = wheelRadius;

      const wheelPositions = [
        { x: -wheelX, z: wheelZOffset },
        { x: wheelX, z: wheelZOffset },
        { x: -wheelX, z: -wheelZOffset },
        { x: wheelX, z: -wheelZOffset },
      ];

      wheelPositions.forEach((pos) => {
        const wheel = new THREE.Mesh(wheelGeo, wheelRubberMat);
        wheel.position.set(pos.x, wheelY, pos.z);
        wheel.castShadow = true;
        group.add(wheel);

        const rim = new THREE.Mesh(rimGeo, wheelRimMat);
        rim.position.set(pos.x, wheelY, pos.z);
        group.add(rim);
      });

      // 4. Front Dual Headlights
      const hlGeo = new THREE.BoxGeometry(0.35, 0.18, 0.08);
      const hlLeft = new THREE.Mesh(hlGeo, headlightMat);
      hlLeft.position.set(-width * 0.36, chassis.position.y + 0.05, length / 2 + 0.02);
      group.add(hlLeft);
      headlightMeshes.push(hlLeft);

      const hlRight = new THREE.Mesh(hlGeo, headlightMat);
      hlRight.position.set(width * 0.36, chassis.position.y + 0.05, length / 2 + 0.02);
      group.add(hlRight);
      headlightMeshes.push(hlRight);

      // Front Radiator Grille
      const grilleGeo = new THREE.BoxGeometry(width * 0.42, 0.22, 0.06);
      const grille = new THREE.Mesh(grilleGeo, blackTrimMat);
      grille.position.set(0, chassis.position.y + 0.02, length / 2 + 0.02);
      group.add(grille);

      // 5. Rear Dual Brake Lights
      const blGeo = new THREE.BoxGeometry(0.32, 0.15, 0.08);
      const blLeft = new THREE.Mesh(blGeo, brakeLightMat);
      blLeft.position.set(-width * 0.36, chassis.position.y + 0.08, -length / 2 - 0.02);
      group.add(blLeft);
      brakeLightMeshes.push(blLeft);

      const blRight = new THREE.Mesh(blGeo, brakeLightMat);
      blRight.position.set(width * 0.36, chassis.position.y + 0.08, -length / 2 - 0.02);
      group.add(blRight);
      brakeLightMeshes.push(blRight);

      // 6. Special Accessories: Taxi Roof Sign / Police Siren Bar
      if (vehicleType === 'taxi') {
        const taxiSignGeo = new THREE.BoxGeometry(0.65, 0.2, 0.3);
        const taxiSignMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        const taxiSign = new THREE.Mesh(taxiSignGeo, taxiSignMat);
        taxiSign.position.set(0, roof.position.y + 0.14, 0);
        group.add(taxiSign);

        const taxiLight = new THREE.PointLight(0xfacc15, 2, 6);
        taxiLight.position.set(0, roof.position.y + 0.2, 0);
        group.add(taxiLight);
      } else if (vehicleType === 'police') {
        const sirenBarGeo = new THREE.BoxGeometry(1.1, 0.15, 0.25);
        const sirenBarMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
        roofLightMesh = new THREE.Mesh(sirenBarGeo, sirenBarMat);
        roofLightMesh.position.set(0, roof.position.y + 0.12, 0);
        group.add(roofLightMesh);
      }

      // 7. 3D Floating Horn Sprite Banner
      const honkSprite = createHonkSprite();
      group.add(honkSprite);

      return {
        group,
        headlightMeshes,
        brakeLightMeshes,
        roofLightMesh,
        honkSprite,
      };
    };

    // Instantiate 20 realistic NYC vehicles across city streets
    const VEHICLE_CONFIGS: Array<{ type: 'taxi' | 'police' | 'sedan' | 'suv' | 'van'; colorHex: number }> = [
      { type: 'taxi', colorHex: 0xfacc15 },
      { type: 'taxi', colorHex: 0xfacc15 },
      { type: 'taxi', colorHex: 0xfacc15 },
      { type: 'police', colorHex: 0x0284c7 },
      { type: 'police', colorHex: 0x0284c7 },
      { type: 'sedan', colorHex: 0x0f172a }, // Black executive
      { type: 'sedan', colorHex: 0xdc2626 }, // Red sport sedan
      { type: 'sedan', colorHex: 0x2563eb }, // Blue metallic
      { type: 'sedan', colorHex: 0x94a3b8 }, // Silver chrome
      { type: 'suv', colorHex: 0x1e293b },   // Dark SUV
      { type: 'suv', colorHex: 0xffffff },   // White SUV
      { type: 'van', colorHex: 0x3b82f6 },   // Delivery van blue
      { type: 'van', colorHex: 0xf97316 },   // Delivery van orange
      { type: 'taxi', colorHex: 0xfacc15 },
      { type: 'sedan', colorHex: 0x10b981 }, // Emerald green
      { type: 'sedan', colorHex: 0x64748b }, // Slate grey
      { type: 'police', colorHex: 0x0284c7 },
      { type: 'suv', colorHex: 0x0284c7 },
      { type: 'taxi', colorHex: 0xfacc15 },
      { type: 'van', colorHex: 0xffffff },
    ];

    VEHICLE_CONFIGS.forEach((cfg, idx) => {
      const v = createCityVehicleMesh(cfg.type, cfg.colorHex);
      const spawn = getRandomCitySpawnRightLane();

      v.group.position.set(spawn.x, 0, spawn.z);
      v.group.rotation.y = spawn.heading;
      scene.add(v.group);

      trafficNpcList.push({
        id: idx,
        vehicleType: cfg.type,
        group: v.group,
        headlightMeshes: v.headlightMeshes,
        brakeLightMeshes: v.brakeLightMeshes,
        roofLightMesh: v.roofLightMesh,
        honkSprite: v.honkSprite,
        x: spawn.x,
        z: spawn.z,
        rotation: spawn.heading,
        speed: 10.0 + Math.random() * 4.0,
        targetSpeed: 12.0,
        lastIntersectionKey: spawn.intersectionKey,
        isHonking: false,
        honkTimerSec: 0,
        bodyColorHex: cfg.colorHex,
      });
    });

    // --- 3C. HOLOGRAPHIC GPS WAYPOINT BEACON ---
    const waypointGroup = new THREE.Group();
    waypointGroup.visible = false;

    // Glowing Light Beam Pillar
    const beamGeo = new THREE.CylinderGeometry(0.8, 1.2, 50, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.y = 25;
    waypointGroup.add(beamMesh);

    // Ground Target Rings
    const ringGeo = new THREE.RingGeometry(1.5, 2.2, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.1;
    waypointGroup.add(ringMesh);

    // Floating Holographic Diamond Pin
    const diamondGeo = new THREE.OctahedronGeometry(1.2);
    const diamondMat = new THREE.MeshStandardMaterial({
      color: 0xfcbbe01,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.9,
    });
    const diamondMesh = new THREE.Mesh(diamondGeo, diamondMat);
    diamondMesh.position.y = 6;
    waypointGroup.add(diamondMesh);

    // Point Light Source
    const wpLight = new THREE.PointLight(0xf59e0b, 5, 25);
    wpLight.position.y = 4;
    waypointGroup.add(wpLight);

    scene.add(waypointGroup);

    // 3D Navigation Guide Arrow above Player Head
    const navArrowGroup = new THREE.Group();
    navArrowGroup.position.set(0, 3.2, 0);
    
    // Arrow Cone Mesh
    const arrowGeo = new THREE.ConeGeometry(0.4, 1.2, 8);
    arrowGeo.rotateX(Math.PI / 2); // Point forward
    const arrowMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.8,
      roughness: 0.2,
      metalness: 0.8,
    });
    const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
    navArrowGroup.add(arrowMesh);
    navArrowGroup.visible = false;

    // Ground Path Line between Player and Waypoint
    const pathLineGeo = new THREE.BufferGeometry();
    const pathPositions = new Float32Array(6); // 2 points (x,y,z)
    pathLineGeo.setAttribute('position', new THREE.BufferAttribute(pathPositions, 3));
    const pathLineMat = new THREE.LineDashedMaterial({
      color: 0xf59e0b,
      dashSize: 1.5,
      gapSize: 0.8,
      scale: 1,
      linewidth: 3,
    });
    const navPathLine = new THREE.Line(pathLineGeo, pathLineMat);
    navPathLine.visible = false;
    scene.add(navPathLine);

    // --- 4. PLAYER & HOVERBOARD MODEL (TENZA HOVER & TENZA BOARDS) ---
    const playerGroup = new THREE.Group();
    playerGroup.add(navArrowGroup);
    scene.add(playerGroup);

    // HOVERBOARD MESH (TENZA HIGH-TECH HOVERBOARD)
    const boardGroup = new THREE.Group();
    
    // Main Aerodynamic Chassis
    const deckBodyGeo = new THREE.BoxGeometry(0.95, 0.14, 2.3);
    const deckBodyMat = new THREE.MeshStandardMaterial({ color: 0x12131a, roughness: 0.25, metalness: 0.85 });
    const deckBodyMesh = new THREE.Mesh(deckBodyGeo, deckBodyMat);
    deckBodyMesh.castShadow = true;
    boardGroup.add(deckBodyMesh);

    // Beveled Side Wings & Nose/Tail Bumper
    const bumperGeo = new THREE.BoxGeometry(1.02, 0.10, 0.3);
    const bumperMat = new THREE.MeshStandardMaterial({ color: 0x1e202e, roughness: 0.4, metalness: 0.7 });
    const frontBumper = new THREE.Mesh(bumperGeo, bumperMat);
    frontBumper.position.set(0, 0, 1.05);
    boardGroup.add(frontBumper);

    const rearBumper = new THREE.Mesh(bumperGeo, bumperMat);
    rearBumper.position.set(0, 0, -1.05);
    boardGroup.add(rearBumper);

    // Textured Hexagonal Traction Pads
    const padShape = new THREE.BoxGeometry(0.72, 0.04, 0.65);
    const padMat = new THREE.MeshStandardMaterial({ color: 0x090a0f, roughness: 0.95 });
    
    const leftPad = new THREE.Mesh(padShape, padMat);
    leftPad.position.set(0, 0.08, -0.65);
    boardGroup.add(leftPad);

    const rightPad = new THREE.Mesh(padShape, padMat);
    rightPad.position.set(0, 0.08, 0.65);
    boardGroup.add(rightPad);

    // Center Digital LCD Screen Bridge
    const lcdScreenGeo = new THREE.BoxGeometry(0.4, 0.05, 0.35);
    const lcdScreenMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff });
    const lcdScreenMesh = new THREE.Mesh(lcdScreenGeo, lcdScreenMat);
    lcdScreenMesh.position.set(0, 0.08, 0);
    boardGroup.add(lcdScreenMesh);

    // 360 Perimeter Glowing LED Neon Strip
    const ledGeo = new THREE.BoxGeometry(0.98, 0.06, 2.34);
    const ledMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff });
    const ledMesh = new THREE.Mesh(ledGeo, ledMat);
    ledMesh.position.y = -0.02;
    boardGroup.add(ledMesh);

    // Hoverboard Front Headlight Spotlight
    const headlightSpot = new THREE.SpotLight(0xffffff, 0, 50, Math.PI / 5, 0.4, 1.5);
    headlightSpot.position.set(0, 0.25, 1.15);
    const headlightTarget = new THREE.Object3D();
    headlightTarget.position.set(0, -0.2, 30);
    boardGroup.add(headlightTarget);
    headlightSpot.target = headlightTarget;
    headlightSpot.castShadow = true;
    boardGroup.add(headlightSpot);

    // Bottom Magnetic Levitation Thruster Torus Rings
    const thrusterRingGeo = new THREE.TorusGeometry(0.32, 0.06, 12, 24);
    const thrusterRingMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff });
    
    const frontThruster = new THREE.Mesh(thrusterRingGeo, thrusterRingMat);
    frontThruster.rotation.x = Math.PI / 2;
    frontThruster.position.set(0, -0.12, 0.7);
    boardGroup.add(frontThruster);

    const rearThruster = new THREE.Mesh(thrusterRingGeo, thrusterRingMat);
    rearThruster.rotation.x = Math.PI / 2;
    rearThruster.position.set(0, -0.12, -0.7);
    boardGroup.add(rearThruster);

    // Internal Repulsor Turbine Fan Blades
    const turbineBladeGroup = () => {
      const g = new THREE.Group();
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.9, roughness: 0.2 }));
      g.add(hub);
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.05), new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.9, roughness: 0.1 }));
        blade.rotation.y = (b * Math.PI) / 2;
        blade.position.x = 0.12 * Math.cos((b * Math.PI) / 2);
        blade.position.z = 0.12 * Math.sin((b * Math.PI) / 2);
        g.add(blade);
      }
      return g;
    };

    const frontTurbine = turbineBladeGroup();
    frontTurbine.position.set(0, -0.12, 0.7);
    boardGroup.add(frontTurbine);

    const rearTurbine = turbineBladeGroup();
    rearTurbine.position.set(0, -0.12, -0.7);
    boardGroup.add(rearTurbine);

    // Glowing Ion Core Spheres
    const ionCoreGeo = new THREE.SphereGeometry(0.12, 12, 12);
    const ionCoreMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff, transparent: true, opacity: 0.85 });
    
    const frontIonCore = new THREE.Mesh(ionCoreGeo, ionCoreMat);
    frontIonCore.position.set(0, -0.12, 0.7);
    boardGroup.add(frontIonCore);

    const rearIonCore = new THREE.Mesh(ionCoreGeo, ionCoreMat);
    rearIonCore.position.set(0, -0.12, -0.7);
    boardGroup.add(rearIonCore);

    // Anti-Grav Ground Halo Disc (projects onto ground beneath board)
    const groundHaloGeo = new THREE.PlaneGeometry(1.6, 3.2);
    const groundHaloMat = new THREE.MeshBasicMaterial({
      color: 0x00e0ff,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const groundHaloDisc = new THREE.Mesh(groundHaloGeo, groundHaloMat);
    groundHaloDisc.rotation.x = -Math.PI / 2;
    groundHaloDisc.position.set(0, -0.22, 0);
    boardGroup.add(groundHaloDisc);

    // Glowing Boost Plumes/Cylinders (hidden by default, glowing/pulsing when boost is active)
    const boostGeo = new THREE.CylinderGeometry(0.24, 0.05, 0.75, 16, 1, true);
    boostGeo.translate(0, -0.375, 0); // shifts origin so scaling Y scales downwards
    const boostMat = new THREE.MeshBasicMaterial({
      color: 0xffaa00,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide
    });
    
    const frontBoostGlow = new THREE.Mesh(boostGeo, boostMat);
    frontBoostGlow.position.set(0, -0.12, 0.7);
    frontBoostGlow.visible = false;
    boardGroup.add(frontBoostGlow);
    
    const rearBoostGlow = new THREE.Mesh(boostGeo, boostMat);
    rearBoostGlow.position.set(0, -0.12, -0.7);
    rearBoostGlow.visible = false;
    boardGroup.add(rearBoostGlow);

    // Front Dual LED Headlights
    const headlightGeo = new THREE.BoxGeometry(0.2, 0.04, 0.05);
    const headlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const leftHeadlight = new THREE.Mesh(headlightGeo, headlightMat);
    leftHeadlight.position.set(-0.3, 0.02, 1.16);
    boardGroup.add(leftHeadlight);

    const rightHeadlight = new THREE.Mesh(headlightGeo, headlightMat);
    rightHeadlight.position.set(0.3, 0.02, 1.16);
    boardGroup.add(rightHeadlight);

    // Ground LED Point Light
    const ledPointLight = new THREE.PointLight(0x00e0ff, 2.5, 9);
    ledPointLight.position.y = -0.3;
    boardGroup.add(ledPointLight);

    // Ultimate Divine Wings (for Ultimate Hoverboard model 12)
    const ultimateWingsGroup = new THREE.Group();
    
    const leftRingGeo = new THREE.TorusGeometry(0.5, 0.04, 8, 24);
    const leftRingMat = new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.9 });
    const leftRing = new THREE.Mesh(leftRingGeo, leftRingMat);
    leftRing.scale.set(1.8, 0.5, 1.0);
    leftRing.position.set(-0.7, 0, 0);
    leftRing.rotation.y = Math.PI / 2;
    ultimateWingsGroup.add(leftRing);
    
    const rightRing = new THREE.Mesh(leftRingGeo, leftRingMat);
    rightRing.scale.set(1.8, 0.5, 1.0);
    rightRing.position.set(0.7, 0, 0);
    rightRing.rotation.y = Math.PI / 2;
    ultimateWingsGroup.add(rightRing);
    
    // Golden sub-rings for dual-colored plasma look
    const leftInnerRingGeo = new THREE.TorusGeometry(0.35, 0.03, 8, 24);
    const leftInnerRingMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.95 });
    const leftInnerRing = new THREE.Mesh(leftInnerRingGeo, leftInnerRingMat);
    leftInnerRing.scale.set(1.8, 0.5, 1.0);
    leftInnerRing.position.set(-0.72, 0, 0);
    leftInnerRing.rotation.y = Math.PI / 2;
    ultimateWingsGroup.add(leftInnerRing);
    
    const rightInnerRing = new THREE.Mesh(leftInnerRingGeo, leftInnerRingMat);
    rightInnerRing.scale.set(1.8, 0.5, 1.0);
    rightInnerRing.position.set(0.72, 0, 0);
    rightInnerRing.rotation.y = Math.PI / 2;
    ultimateWingsGroup.add(rightInnerRing);

    ultimateWingsGroup.visible = false;
    boardGroup.add(ultimateWingsGroup);

    // High-Speed Visual Skin Particle Trail & Dual Neon Light Ribbon System
    const TRAIL_PARTICLE_COUNT = 240;
    const trailPositions = new Float32Array(TRAIL_PARTICLE_COUNT * 3);
    const trailColors = new Float32Array(TRAIL_PARTICLE_COUNT * 3);

    for (let i = 0; i < TRAIL_PARTICLE_COUNT; i++) {
      trailPositions[i * 3 + 1] = -1000;
    }

    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));

    const trailMat = new THREE.PointsMaterial({
      size: 0.40,
      vertexColors: true,
      transparent: true,
      opacity: 0.90,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    const skinParticleTrail = new THREE.Points(trailGeo, trailMat);
    scene.add(skinParticleTrail);

    // Dual Light Ribbon Trail (Left & Right Thrusters)
    const RIBBON_SEGMENTS = 25;
    // Each segment has 4 vertices (2 for left thruster, 2 for right thruster ribbon width)
    const ribbonPosArr = new Float32Array(RIBBON_SEGMENTS * 4 * 3);
    const ribbonColArr = new Float32Array(RIBBON_SEGMENTS * 4 * 3);

    const ribbonGeo = new THREE.BufferGeometry();
    ribbonGeo.setAttribute('position', new THREE.BufferAttribute(ribbonPosArr, 3));
    ribbonGeo.setAttribute('color', new THREE.BufferAttribute(ribbonColArr, 3));

    // Create indices for quads
    const ribbonIndices: number[] = [];
    for (let i = 0; i < RIBBON_SEGMENTS - 1; i++) {
      const row1 = i * 4;
      const row2 = (i + 1) * 4;
      // Left ribbon quad
      ribbonIndices.push(row1, row2, row1 + 1);
      ribbonIndices.push(row1 + 1, row2, row2 + 1);
      // Right ribbon quad
      ribbonIndices.push(row1 + 2, row2 + 2, row1 + 3);
      ribbonIndices.push(row1 + 3, row2 + 2, row2 + 3);
    }
    ribbonGeo.setIndex(ribbonIndices);

    const ribbonMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const lightTrailRibbon = new THREE.Mesh(ribbonGeo, ribbonMat);
    scene.add(lightTrailRibbon);

    // Ribbon history ring buffer
    interface RibbonSegment {
      leftX: number; leftY: number; leftZ: number;
      rightX: number; rightY: number; rightZ: number;
    }
    const ribbonHistory: RibbonSegment[] = [];

    interface ParticleState {
      x: number; y: number; z: number;
      vx: number; vy: number; vz: number;
      life: number; maxLife: number;
      r: number; g: number; b: number;
    }

    const trailParticles: ParticleState[] = Array.from({ length: TRAIL_PARTICLE_COUNT }, () => ({
      x: 0, y: -1000, z: 0,
      vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 1,
      r: 0, g: 0.8, b: 1,
    }));
    let nextParticleIndex = 0;

    playerGroup.add(boardGroup);

    // --- TENZA HOVER CHARACTER MESH ---
    const characterGroup = new THREE.Group();
    
    // Color Palette based on TENZA HOVER Character Reference Sheet
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xdfa082, roughness: 0.6 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x1f1f23, roughness: 0.9 });
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0x111625, roughness: 0.45 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 });
    const sneakerSoleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
    const sneakerLedMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff });
    const cyanNeonMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.5 });

    // 1. HIGH-TOP SNEAKERS & FEET (Positioned diagonally for hoverboard stance)
    const createSneaker = (x: number, z: number, angle: number) => {
      const sneakerGroup = new THREE.Group();
      sneakerGroup.position.set(x, 0.08, z);
      sneakerGroup.rotation.y = angle;

      // Sole
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.42), sneakerSoleMat);
      sole.position.y = 0.04;
      sneakerGroup.add(sole);

      // Sneaker Upper Body
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.4), pantsMat);
      upper.position.y = 0.14;
      sneakerGroup.add(upper);

      // Cyan LED Sole Strip
      const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.02, 0.43), sneakerLedMat);
      ledStrip.position.y = 0.08;
      sneakerGroup.add(ledStrip);

      return sneakerGroup;
    };

    const leftSneaker = createSneaker(-0.18, -0.45, Math.PI / 12);
    characterGroup.add(leftSneaker);

    const rightSneaker = createSneaker(0.18, 0.45, -Math.PI / 12);
    characterGroup.add(rightSneaker);

    // 2. LEGS & TACTICAL CARGO PANTS
    const legGeo = new THREE.CylinderGeometry(0.11, 0.10, 0.8, 12);
    
    const leftLeg = new THREE.Mesh(legGeo, pantsMat);
    leftLeg.position.set(-0.20, 0.52, -0.42);
    leftLeg.rotation.z = 0.1;
    characterGroup.add(leftLeg);

    const rightLeg = new THREE.Mesh(legGeo, pantsMat);
    rightLeg.position.set(0.20, 0.52, 0.42);
    rightLeg.rotation.z = -0.1;
    characterGroup.add(rightLeg);

    // Cargo Side Pockets
    const pocketGeo = new THREE.BoxGeometry(0.08, 0.2, 0.16);
    const leftPocket = new THREE.Mesh(pocketGeo, pantsMat);
    leftPocket.position.set(-0.32, 0.52, -0.42);
    characterGroup.add(leftPocket);

    const rightPocket = new THREE.Mesh(pocketGeo, pantsMat);
    rightPocket.position.set(0.32, 0.52, 0.42);
    characterGroup.add(rightPocket);

    // 3. TORSO & TENZA TECHWEAR HOODIE / JACKET
    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 1.25, 0);

    // Inner White Shirt
    const shirt = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.7, 0.28), shirtMat);
    shirt.position.y = 0.02;
    torsoGroup.add(shirt);

    // Open Jacket Outer Shell
    const jacket = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.76, 0.38), jacketMat);
    jacket.castShadow = true;
    torsoGroup.add(jacket);

    // TENZA Triangle Logo on Chest (Glow Cyan)
    const chestLogo = new THREE.Mesh(new THREE.CircleGeometry(0.1, 3), cyanNeonMat);
    chestLogo.position.set(0, 0.12, 0.20);
    torsoGroup.add(chestLogo);

    // TENZA Triangle Logo on Back (Glow Cyan)
    const backLogo = new THREE.Mesh(new THREE.CircleGeometry(0.14, 3), cyanNeonMat);
    backLogo.position.set(0, 0.12, -0.20);
    backLogo.rotation.y = Math.PI;
    torsoGroup.add(backLogo);

    // Hood Ring around Neck
    const hoodRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.08, 8, 16), jacketMat);
    hoodRing.position.set(0, 0.38, -0.05);
    hoodRing.rotation.x = Math.PI / 3;
    torsoGroup.add(hoodRing);

    // 4. ARMS & FINGERLESS GLOVES (Balanced stance)
    const armGeo = new THREE.CylinderGeometry(0.08, 0.07, 0.65, 12);
    
    // Left Arm
    const leftArmGroup = new THREE.Group();
    leftArmGroup.position.set(-0.35, 1.25, 0);
    const leftArm = new THREE.Mesh(armGeo, jacketMat);
    leftArm.position.y = -0.25;
    leftArm.rotation.z = Math.PI / 8;
    leftArmGroup.add(leftArm);

    // Sleeve Neon Strip
    const leftSleeveNeon = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.12), cyanNeonMat);
    leftSleeveNeon.position.set(-0.08, -0.25, 0);
    leftArmGroup.add(leftSleeveNeon);

    // Left Glove
    const leftGlove = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 12), gloveMat);
    leftGlove.position.set(-0.12, -0.58, 0);
    leftArmGroup.add(leftGlove);

    characterGroup.add(leftArmGroup);

    // Right Arm
    const rightArmGroup = new THREE.Group();
    rightArmGroup.position.set(0.35, 1.25, 0);
    const rightArm = new THREE.Mesh(armGeo, jacketMat);
    rightArm.position.y = -0.25;
    rightArm.rotation.z = -Math.PI / 8;
    rightArmGroup.add(rightArm);

    // Sleeve Neon Strip
    const rightSleeveNeon = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.12), cyanNeonMat);
    rightSleeveNeon.position.set(0.08, -0.25, 0);
    rightArmGroup.add(rightSleeveNeon);

    // Right Glove
    const rightGlove = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 12), gloveMat);
    rightGlove.position.set(0.12, -0.58, 0);
    rightArmGroup.add(rightGlove);

    characterGroup.add(rightArmGroup);

    characterGroup.add(torsoGroup);

    // 5. HEAD, FACE & CYBERPUNK SPIKY HAIR
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.78, 0);

    // Face / Head
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.20, 16, 16), skinMat);
    headGroup.add(headMesh);

    // Eyes
    const eyeGeo = new THREE.SphereGeometry(0.025, 8, 8);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.07, 0.02, 0.17);
    headGroup.add(leftEye);

    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.07, 0.02, 0.17);
    headGroup.add(rightEye);

    // Spiky Hair Spikes
    const hairGroup = new THREE.Group();
    const spikeGeo = new THREE.ConeGeometry(0.07, 0.22, 5);
    
    const hairSpikePositions = [
      [0, 0.18, 0], [0.08, 0.17, 0.05], [-0.08, 0.17, 0.05],
      [0, 0.16, 0.12], [0.12, 0.14, -0.05], [-0.12, 0.14, -0.05],
      [0, 0.15, -0.12], [0.06, 0.18, -0.08], [-0.06, 0.18, -0.08]
    ];

    hairSpikePositions.forEach(([hx, hy, hz]) => {
      const spike = new THREE.Mesh(spikeGeo, hairMat);
      spike.position.set(hx, hy, hz);
      spike.rotation.x = -Math.PI / 8;
      hairGroup.add(spike);
    });

    headGroup.add(hairGroup);

    // --- ACCESSORY 3D MESHES ---
    // 1. Helmet (ID 0)
    const helmetGroup = new THREE.Group();
    const helmetDome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 16, 0, Math.PI * 2, 0, Math.PI * 0.65), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3 }));
    helmetDome.position.y = 0.04;
    const helmetVisor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.12), new THREE.MeshBasicMaterial({ color: 0x00e0ff }));
    helmetVisor.position.set(0, 0.02, 0.15);
    helmetGroup.add(helmetDome, helmetVisor);
    helmetGroup.visible = false;
    headGroup.add(helmetGroup);

    // 2. Goggles (ID 1)
    const gogglesGroup = new THREE.Group();
    const gogglesFrame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
    gogglesFrame.position.set(0, 0.02, 0.18);
    const gogglesLens = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    gogglesLens.position.set(0, 0.02, 0.22);
    gogglesGroup.add(gogglesFrame, gogglesLens);
    gogglesGroup.visible = false;
    headGroup.add(gogglesGroup);

    // 3. Backpack (ID 2)
    const backpackGroup = new THREE.Group();
    const backpackBody = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.52, 0.22), new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.4 }));
    backpackBody.position.set(0, 0.12, -0.28);
    const backpackLed = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.35, 0.02), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    backpackLed.position.set(0, 0.12, -0.40);
    backpackGroup.add(backpackBody, backpackLed);
    backpackGroup.visible = false;
    torsoGroup.add(backpackGroup);

    // 4. Quantum Ailerons (ID 3)
    const aileronGroup = new THREE.Group();
    const leftWing = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.04, 0.22), new THREE.MeshBasicMaterial({ color: 0x10b981 }));
    leftWing.position.set(-0.65, 0.05, 0);
    leftWing.rotation.z = Math.PI / 12;
    const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.04, 0.22), new THREE.MeshBasicMaterial({ color: 0x10b981 }));
    rightWing.position.set(0.65, 0.05, 0);
    rightWing.rotation.z = -Math.PI / 12;
    aileronGroup.add(leftWing, rightWing);
    aileronGroup.visible = false;
    boardGroup.add(aileronGroup);

    characterGroup.add(headGroup);
    playerGroup.add(characterGroup);

    // 3D Holographic Quantum Energy Shield Dome (visible when Bouclier Quantique / Accessory 6 is equipped)
    const shieldGeo = new THREE.SphereGeometry(1.6, 24, 24);
    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.35,
      roughness: 0.1,
      metalness: 0.8,
      emissive: 0x00a8ff,
      emissiveIntensity: 0.6,
      side: THREE.DoubleSide,
    });
    const quantumShieldDome = new THREE.Mesh(shieldGeo, shieldMat);
    quantumShieldDome.position.y = 0.9;
    quantumShieldDome.visible = false;
    playerGroup.add(quantumShieldDome);

    // Expanded Selection Volume around Character & Hoverboard (Wide Hitbox Everywhere Around Character & Board)
    const selectionVolumeGeo = new THREE.CylinderGeometry(2.8, 2.8, 4.0, 16);
    const selectionVolumeMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const selectionVolumeMesh = new THREE.Mesh(selectionVolumeGeo, selectionVolumeMat);
    selectionVolumeMesh.position.y = 1.2;
    playerGroup.add(selectionVolumeMesh);

    // Physics / Velocity variables
    let posX = 0;
    let posZ = 0;
    let posY = 0.4;
    let rotationAngle = 0; // facing direction
    let speed = 0; // m/s
    let verticalVelocity = 0;
    let ragdollTimeRemaining = 0;
    let lastObstacleImpactTime = 0;
    let triggerJump = false;
    let jumpVel = 0;
    let jumpOffset = 0;

    // --- TELEPORTATION & HIGHWAY SYSTEM VARIABLES ---
    let lastWorldPos = { x: 100, y: 0.4, z: 205 };
    let teleportCooldown = 0;
    let teleportFxTimer = 0;
    let cameraFovBump = 0;

    // --- 5. CONTROLS LISTENER (Mouse & Keyboard) ---
    let leftButtonDown = false;
    let rightButtonDown = false;
    let middleButtonDown = false;
    let isOrbitingCameraActive = false;
    let cameraOrbitYaw = 0;
    let cameraOrbitPitch = 0;
    let cameraZoomDistance = 8.0;
    let prevMouseX: number | null = null;
    let prevMouseY: number | null = null;

    let keyLeft = false;
    let keyRight = false;
    let keyForward = false;
    let keyBack = false;
    let keyShift = false;
    let keyCtrl = false;
    let mouseNormX = 0; // -1 (left) to +1 (right)
    let mouseNormY = 0; // -1 (top) to +1 (bottom)

    const handleMouseMove = (e: MouseEvent) => {
      mouseNormX = (e.clientX / window.innerWidth) * 2 - 1;
      mouseNormY = (e.clientY / window.innerHeight) * 2 - 1;
      if (e.ctrlKey) keyCtrl = true;

      const deltaX = e.movementX !== undefined && e.movementX !== 0 
        ? e.movementX 
        : (prevMouseX !== null ? e.clientX - prevMouseX : 0);
      const deltaY = e.movementY !== undefined && e.movementY !== 0 
        ? e.movementY 
        : (prevMouseY !== null ? e.clientY - prevMouseY : 0);

      prevMouseX = e.clientX;
      prevMouseY = e.clientY;

      // Orbit camera around player when holding Ctrl + Right Click OR Left + Middle Click
      const isCtrlRightActive = (e.ctrlKey || keyCtrl) && rightButtonDown;
      const isLeftMiddleActive = leftButtonDown && middleButtonDown;

      if (isCtrlRightActive || isLeftMiddleActive) {
        isOrbitingCameraActive = true;
        const yawSpeed = 0.009;
        const pitchSpeed = 0.025;
        cameraOrbitYaw += deltaX * yawSpeed;
        // Allows pitch adjustment from looking below (-8.0) up to raising camera high above player (+20.0)
        cameraOrbitPitch = Math.max(-8.0, Math.min(20.0, cameraOrbitPitch - deltaY * pitchSpeed));
      }

      // Pointer cursor feedback when hovering over/around the character & hoverboard selection zone
      const rect = domElem.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        mouseVector.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        mouseVector.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(mouseVector, camera);

        const intersects = raycaster.intersectObjects([playerGroup], true);
        const playerCenter = playerGroup.position.clone();
        playerCenter.y += 0.8;
        playerCenter.project(camera);
        const pxX = ((playerCenter.x + 1) * rect.width) / 2;
        const pxY = ((-playerCenter.y + 1) * rect.height) / 2;
        const screenDist = Math.hypot((e.clientX - rect.left) - pxX, (e.clientY - rect.top) - pxY);

        if (intersects.length > 0 || screenDist < 120) {
          domElem.style.cursor = 'pointer';
        } else {
          domElem.style.cursor = 'default';
        }
      }
    };

    const updateControlState = () => {
      const isMounted = stateRef.current.isMounted;
      const isLeft = isMounted ? leftButtonDown : (leftButtonDown || keyLeft);
      const isRight = isMounted ? (rightButtonDown && !keyCtrl) : ((rightButtonDown && !keyCtrl) || keyRight);
      const isOrbiting = (keyCtrl && rightButtonDown) || (leftButtonDown && middleButtonDown) || isOrbitingCameraActive;

      setGameState((prev) => ({
        ...prev,
        mouseState: { 
          ...(prev.mouseState || { leftDown: false, rightDown: false, wheelDelta: 0 }), 
          leftDown: leftButtonDown, 
          rightDown: rightButtonDown && !keyCtrl, 
          middleDown: middleButtonDown,
          isOrbitingCamera: isOrbiting,
        },
        footPressure: {
          left: isLeft ? 100 : 0,
          right: isRight ? 100 : 0,
        },
      }));
    };

    let lastMiddleClickTime = 0;
    let lastWheelScrollTime = 0;
    let wheelScrollCount = 0;
    let middleClickCount = 0;

    const handleMouseDown = (e: MouseEvent) => {
      if (isPausedRef.current) return;
      if (e.ctrlKey) keyCtrl = true;
      if (e.button === 0) leftButtonDown = true; // Left click
      if (e.button === 1) {
        middleButtonDown = true;
        // Middle click / wheel press shortcut only triggers if Left Click is NOT held down (prevents accidental throttle reset when camera orbiting)
        if (!leftButtonDown && stateRef.current.isMounted && !stateRef.current.isRagdoll && (stateRef.current.isBoardPowered ?? true)) {
          const now = performance.now();
          if (now - lastMiddleClickTime < 600) {
            middleClickCount++;
          } else {
            middleClickCount = 1;
          }
          lastMiddleClickTime = now;

          if (middleClickCount >= 3) {
            // 3 clicks on wheel = negative gas!
            setGameState((prev) => {
              audioEngine.playBuzzer?.();
              return {
                ...prev,
                throttlePercent: -50, // GAZ AU NÉGATIF !
              };
            });
            middleClickCount = 0;
          } else if (middleClickCount === 2) {
            // 2 clicks = 100% gaz max
            setGameState((prev) => {
              audioEngine.playOverdriveSound?.();
              return {
                ...prev,
                throttlePercent: 100, // GAZ MAXIMAL 100%
              };
            });
          } else {
            // 1 click = throttle to 0
            setGameState((prev) => ({
              ...prev,
              throttlePercent: 0,
            }));
          }
        }
      }
      if (e.button === 2) rightButtonDown = true; // Right click
      updateControlState();
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (e.button === 0) leftButtonDown = false;
      if (e.button === 1) middleButtonDown = false;
      if (e.button === 2) rightButtonDown = false;
      updateControlState();
    };

    const handleWheel = (e: WheelEvent) => {
      // Wheel up = negative deltaY (throttle up), Wheel down = positive deltaY (throttle down/reverse)
      if (stateRef.current.isMounted && !stateRef.current.isRagdoll && (stateRef.current.isBoardPowered ?? true)) {
        const now = performance.now();
        const isPrecise = middleButtonDown || stateRef.current.isPreciseThrottleMode;
        const step = isPrecise ? 1.0 : 12.5;

        if (!isPrecise && now - lastWheelScrollTime < 250 && e.deltaY < 0) {
          wheelScrollCount++;
          if (wheelScrollCount >= 2) { // Rapid double scroll up = 100% gaz max
            setGameState((prev) => {
              audioEngine.playOverdriveSound?.();
              return {
                ...prev,
                throttlePercent: 100, // GAZ MAXIMAL 100%
              };
            });
            wheelScrollCount = 0;
          }
        } else {
          wheelScrollCount = 1;
        }
        lastWheelScrollTime = now;

        setGameState((prev) => {
          const currentThrottle = prev.throttlePercent ?? 0;
          let newThrottle = currentThrottle;
          if (e.deltaY < 0) {
            newThrottle = Math.min(100, currentThrottle + step);
          } else if (e.deltaY > 0) {
            newThrottle = Math.max(-50, currentThrottle - step);
          }
          return {
            ...prev,
            throttlePercent: newThrottle,
            isCruiseControlOn: false,
          };
        });
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault(); // Prevent standard right-click context menu
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const isInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if (isInput) return;

      if (isPausedRef.current) return;
      const code = e.key ? e.key.toUpperCase() : '';
      
      if (code === 'I') {
        cameraZoomDistance = Math.max(3.0, cameraZoomDistance - 1.2);
      }
      if (code === 'O') {
        cameraZoomDistance = Math.min(28.0, cameraZoomDistance + 1.2);
      }

      if (e.key === 'Control' || e.ctrlKey || code === 'CONTROL') {
        keyCtrl = true;
        updateControlState();
        return;
      }

      if (e.ctrlKey || keyCtrl || e.metaKey) {
        if (code === 'W' || code === 'S' || code === 'A' || code === 'D' || e.key.startsWith('Arrow')) {
          e.preventDefault();
          return;
        }
      }

      if (e.key === 'Shift') { keyShift = true; }
      
      // Keyboard WASD / ZQSD / Arrows only control walking movement when DISMOUNTED (on foot)
      if (!stateRef.current.isMounted) {
        if (code === 'A' || code === 'Q' || e.key === 'ArrowLeft') {
          keyLeft = true;
          updateControlState();
        }
        if (code === 'D' || e.key === 'ArrowRight') {
          keyRight = true;
          updateControlState();
        }
        if (code === 'W' || code === 'Z' || e.key === 'ArrowUp') {
          keyForward = true;
        }
        if (code === 'S' || e.key === 'ArrowDown') {
          keyBack = true;
        }
      } else {
        // Mounted on hoverboard: Hoverboard is exclusively controlled via mouse clicks & wheel
        // S or Down Arrow acts as quick emergency brake for autopilot & cruise control
        if (code === 'S' || e.key === 'ArrowDown') {
          if (stateRef.current.isAutopilotOn || stateRef.current.isCruiseControlOn) {
            audioEngine.playBuzzer();
            setGameState((prev) => ({
              ...prev,
              isAutopilotOn: false,
              isCruiseControlOn: false,
              throttlePercent: 0,
              autopilotStatusMsg: "🛑 Freinage d'urgence - Autopilot & Cruise Désactivés",
            }));
          }
        }
      }

      if (code === 'P') {
        // Toggle Autopilot Mode (Strictly City Only)
        setGameState((prev) => {
          const equippedId = prev.equippedHoverboardId;
          const apModule = prev.autopilotModules?.[equippedId];

          if (!apModule) {
            audioEngine.playBuzzer();
            return {
              ...prev,
              autopilotStatusMsg: "⚠️ Autopilot indisponible ! Achetez un module (10K$/12K$) dans la Boutique.",
            };
          }

          const p = prev.playerPosition;
          const isOnHw = isPositionOnHighway(p?.x ?? 0, p?.z ?? 0) || Math.abs(p?.x ?? 0) > 560 || Math.abs(p?.z ?? 0) > 560;

          const nextAp = !(prev.isAutopilotOn ?? false);
          if (nextAp) {
            audioEngine.playAutopilotStart();
            const curKmh = Math.abs(prev.playerSpeedKmh || (isOnHw ? 110 : 35));
            const targetKmh = isOnHw ? Math.min(130, Math.max(80, Math.round(curKmh))) : Math.min(50, Math.max(25, Math.round(curKmh)));
            return {
              ...prev,
              isAutopilotOn: true,
              isCruiseControlOn: true,
              cruiseSpeedKmh: targetKmh,
              autopilotLane: 'right',
              highwayLane: prev.highwayLane || 'right',
              autopilotQueuedTurn: null,
              autopilotWarningSec: 30,
              autopilotStatusMsg: isOnHw
                ? "🛣️ Autopilot Autoroute Activé — Maintien de boucle & vitesse régulée 110 km/h"
                : `🤖 Autopilot Urbain [${String(apModule || '').toUpperCase()}] Activé (Navigation en ville max 50 km/h)`,
            };
          } else {
            audioEngine.playAutopilotStop();
            return {
              ...prev,
              isAutopilotOn: false,
              isCruiseControlOn: false,
              autopilotStatusMsg: "🛑 Autopilot Désactivé — Reprise des commandes manuelles",
            };
          }
        });
      }

      if (code === 'E') {
        // Toggle Dismount / Mount (auto power on when mounting)
        setGameState((prev) => {
          const willMount = !prev.isMounted;
          if (willMount) {
            if (prev.isBoardPowered === false) {
              audioEngine.playBuzzer();
              return prev;
            }
            const isStarter = prev.equippedHoverboardId === 0;
            const isBroken = (prev.boardHealth ?? 100) <= 0;
            if (!isStarter && isBroken) {
              audioEngine.playBuzzer();
              return {
                ...prev,
                autopilotStatusMsg: "⚠️ Hoverboard hors service (0% de vie) ! Réparation de 1000$ requise à la station-service.",
              };
            }
            if (prev.currentBatteryKm <= 0) {
              audioEngine.playBuzzer();
              return prev;
            }
          }
          return {
            ...prev,
            isMounted: willMount,
            isBoardPowered: prev.isBoardPowered,
            isRagdoll: false,
          };
        });
      } else if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        if (stateRef.current.isMounted && !stateRef.current.isRagdoll) {
          triggerJump = true;
        }
      } else if (code === 'F') {
        // Toggle Hoverboard Power ON/OFF (if turned off, character descends/dismounts!)
        setGameState((prev) => {
          const nextPower = !(prev.isBoardPowered ?? true);
          if (!nextPower) {
            audioEngine.playBuzzer();
          } else {
            audioEngine.playPurchaseSound();
          }
          return {
            ...prev,
            isBoardPowered: nextPower,
            isMounted: nextPower ? prev.isMounted : false,
          };
        });
      } else if (code === 'G') {
        onOpenMusicPlayer();
      } else if (code === 'M') {
        onOpenMap();
      } else if (code === 'C') {
        if (stateRef.current.isAutopilotOn) {
          audioEngine.playChime();
          setGameState((prev) => {
            const l = prev.language || 'fr';
            return {
              ...prev,
              autopilotQueuedTurn: 'left',
              autopilotLane: 'left',
              autopilotStatusMsg: t('turn_signal_left', l),
            };
          });
        } else {
          // Toggle Cinematic Drone View
          setGameState((prev) => {
            const nextCinematic = !(prev.isCinematicView ?? false);
            if (nextCinematic) {
              audioEngine.playPurchaseSound();
            } else {
              audioEngine.playBuzzer();
            }
            return {
              ...prev,
              isCinematicView: nextCinematic,
            };
          });
        }
      } else if (code === 'V') {
        // Cycle Driving Mode
        setGameState((prev) => {
          const modes: ('eco' | 'standard' | 'sport')[] = ['eco', 'standard', 'sport'];
          const nextMode = modes[(modes.indexOf(prev.drivingMode || 'standard') + 1) % modes.length];
          return { ...prev, drivingMode: nextMode };
        });
      } else if (code === 'K') {
        // Cycle Mini-Sélecteur d'Heure & Cycle Auto (Touche K)
        setGameState((prev) => {
          audioEngine.playChime();
          // Cycle: 08:00 (Matin) -> 13:00 (Midi) -> 22:00 (Nuit) -> AUTO [K] -> 08:00
          if (prev.isDayNightAutoCycle) {
            return {
              ...prev,
              timeOfDay: 8.0,
              isDayNightAutoCycle: false,
              autopilotStatusMsg: "🌅 Heure : Matin (08:00) [Touche K pour changer]",
            };
          } else if (prev.timeOfDay < 11) {
            return {
              ...prev,
              timeOfDay: 13.0,
              isDayNightAutoCycle: false,
              autopilotStatusMsg: "☀️ Heure : Midi (13:00) [Touche K pour changer]",
            };
          } else if (prev.timeOfDay < 19) {
            return {
              ...prev,
              timeOfDay: 22.0,
              isDayNightAutoCycle: false,
              autopilotStatusMsg: "🌙 Heure : Nuit (22:00) [Touche K pour changer]",
            };
          } else {
            return {
              ...prev,
              isDayNightAutoCycle: true,
              autopilotStatusMsg: "🔄 Cycle Automatique Jour/Nuit activé (Touche K)",
            };
          }
        });
      } else if (code === 'L') {
        // Toggle Headlight ON/OFF
        setGameState((prev) => {
          const nextLight = !(prev.isHeadlightOn ?? false);
          if (nextLight) {
            audioEngine.playPurchaseSound();
          } else {
            audioEngine.playBuzzer();
          }
          return {
            ...prev,
            isHeadlightOn: nextLight,
          };
        });
      } else if (code === 'R') {
        // Toggle Cruise Control
        setGameState((prev) => {
          const nextCruise = !(prev.isCruiseControlOn ?? false);
          if (nextCruise) {
            audioEngine.playPurchaseSound();
            const currentKmh = Math.abs(prev.playerSpeedKmh || 15);
            const stats = getEffectiveStats(prev);
            const modeMult = prev.drivingMode === 'sport' ? 1.25 : prev.drivingMode === 'eco' ? 0.85 : 1.0;
            const cruiseCap = Math.min(550, Math.max(25, Math.round(stats.totalMaxSpeed * modeMult * 1.6)));
            return {
              ...prev,
              isCruiseControlOn: true,
              cruiseSpeedKmh: Math.min(cruiseCap, Math.max(15, Math.round(currentKmh))),
              throttlePercent: 0,
            };
          } else {
            audioEngine.playBuzzer();
            return {
              ...prev,
              isCruiseControlOn: false,
              isAutopilotOn: false,
              autopilotStatusMsg: "🛑 Régulateur & Autopilot Désactivés",
            };
          }
        });
      } else if (code === 'EQUAL' || code === 'NUMPADADD' || e.key === '+' || e.key === '=') {
        e.preventDefault();
        // Increase cruise speed by 5 if cruise control is active (up to 550 Km/h depending on vehicle stats)
        setGameState((prev) => {
          if (prev.isCruiseControlOn) {
            const stats = getEffectiveStats(prev);
            const modeMult = prev.drivingMode === 'sport' ? 1.25 : prev.drivingMode === 'eco' ? 0.85 : 1.0;
            const cruiseCap = Math.min(550, Math.max(25, Math.round(stats.totalMaxSpeed * modeMult * 1.6)));
            return {
              ...prev,
              throttlePercent: 0,
              cruiseSpeedKmh: Math.min(cruiseCap, (prev.cruiseSpeedKmh ?? 25) + 5),
            };
          } else {
            return {
              ...prev,
              throttlePercent: Math.min(100, (prev.throttlePercent ?? 0) + 10),
            };
          }
        });
      } else if (code === 'MINUS' || code === 'NUMPADSUBTRACT' || e.key === '-' || e.key === '_') {
        e.preventDefault();
        // Decrease cruise speed by 5 if cruise control is active, else decrease throttle by -10%
        setGameState((prev) => {
          if (prev.isCruiseControlOn) {
            return {
              ...prev,
              throttlePercent: 0,
              cruiseSpeedKmh: Math.max(5, (prev.cruiseSpeedKmh ?? 25) - 5),
            };
          } else {
            return {
              ...prev,
              throttlePercent: Math.max(-50, (prev.throttlePercent ?? 0) - 10),
            };
          }
        });
      } else if (code === 'ESCAPE') {
        onOpenDevHub();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const isInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if (isInput) return;

      const code = e.key ? e.key.toUpperCase() : '';
      if (e.key === 'Control') { keyCtrl = false; updateControlState(); }
      if (e.key === 'Shift') { keyShift = false; }
      if (code === 'A' || e.key === 'ArrowLeft') { keyLeft = false; updateControlState(); }
      if (code === 'D' || e.key === 'ArrowRight') { keyRight = false; updateControlState(); }
      if (code === 'W' || code === 'Z' || e.key === 'ArrowUp') { keyForward = false; }
      if (code === 'S' || e.key === 'ArrowDown') { keyBack = false; }
    };

    const domElem = renderer.domElement;
    const raycaster = new THREE.Raycaster();
    const mouseVector = new THREE.Vector2();

    const handleCanvasClick = (e: MouseEvent) => {
      if (e.button !== 0 || isOrbitingCameraActive) return;
      const rect = domElem.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      mouseVector.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseVector.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouseVector, camera);

      // Check intersections against full playerGroup (character, board, accessories, shield & expanded selection volume)
      const intersects = raycaster.intersectObjects([playerGroup], true);
      const playerCenter = playerGroup.position.clone();
      playerCenter.y += 0.8;
      playerCenter.project(camera);
      const pxX = ((playerCenter.x + 1) * rect.width) / 2;
      const pxY = ((-playerCenter.y + 1) * rect.height) / 2;
      const screenDist = Math.hypot((e.clientX - rect.left) - pxX, (e.clientY - rect.top) - pxY);

      // Hit if ray intersects playerGroup / selection volume or click is within 120px of player center on screen
      if (intersects.length > 0 || screenDist < 120) {
        setGameState((prev) => {
          // Left click only mounts if currently on foot (prevents accidental dismounting while riding)
          if (!prev.isMounted) {
            if (prev.isBoardPowered === false) {
              audioEngine.playBuzzer();
              return prev;
            }
            if (prev.currentBatteryKm <= 0) {
              audioEngine.playBuzzer();
              return prev;
            }
            audioEngine.playPurchaseSound();
            return {
              ...prev,
              isMounted: true,
            };
          }
          return prev;
        });
      }
    };

    domElem.addEventListener('mousedown', handleMouseDown);
    domElem.addEventListener('mouseup', handleMouseUp);
    domElem.addEventListener('click', handleCanvasClick);
    domElem.addEventListener('wheel', handleWheel, { passive: true });
    domElem.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    // --- 6. GAME LOOP ---
    let lastTime = performance.now();
    let lastStateSyncTime = 0;
    let accumulatedDistKm = 0;
    let accumulatedBatteryDrain = 0;
    let accumulatedBatteryRegen = 0;
    let lastAppliedPerfMode: string | null = null;

    // Reusable scratch objects to eliminate GC allocations in the animation loop
    const _scratchActiveColor = new THREE.Color();
    const _scratchSkyColor = new THREE.Color();
    const _scratchSunColor = new THREE.Color();
    const _colDawnA = new THREE.Color(0xfde047);
    const _colDawnB = new THREE.Color(0x38bdf8);
    const _colDuskA = new THREE.Color(0x38bdf8);
    const _colDuskB = new THREE.Color(0x1e1b4b);
    const _scratchCamOffset = new THREE.Vector3();
    const _scratchCamCinematic = new THREE.Vector3();

    const animate = () => {
      requestAnimationFrame(animate);

      const now = performance.now();
      let deltaSec = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      if (isPausedRef.current) {
        deltaSec = 0;
      }

      const currentG = stateRef.current;
      const equippedBoard = HOVERBOARD_MODELS[currentG.equippedHoverboardId] || HOVERBOARD_MODELS[0];

      // --- DYNAMIC PERFORMANCE / LIGHTWEIGHT MODE SYSTEM ---
      const activePerfMode = currentG.performanceMode || 'light';
      if (lastAppliedPerfMode !== activePerfMode) {
        lastAppliedPerfMode = activePerfMode;
        if (activePerfMode === 'light') {
          renderer.setPixelRatio(1.0);
          sunLight.shadow.mapSize.width = 512;
          sunLight.shadow.mapSize.height = 512;
        } else {
          renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
          sunLight.shadow.mapSize.width = 1024;
          sunLight.shadow.mapSize.height = 1024;
        }
      }

      // --- TELEPORTATION SYNC ---
      const tpX = currentG.playerPosition.x;
      const tpY = currentG.playerPosition.y ?? 0.4;
      const tpZ = currentG.playerPosition.z;
      const teleportDist = Math.hypot(tpX - posX, tpZ - posZ);
      let isJustTeleported = false;
      if (teleportDist > 1.2 || Math.abs(tpY - posY) > 1.8) {
        posX = tpX;
        posY = tpY;
        posZ = tpZ;
        if (!currentG.isTeleporting) {
          speed = 0; // Reset momentum ONLY on manual map clicks
        }
        isJustTeleported = true;
        if (!currentG.isTeleporting) {
          audioEngine.playChime();
        }
      }

      // --- EFFECTIVE STATS FROM CUSTOMIZATIONS & ACCESSORIES ---
      const effectiveStats = getEffectiveStats(currentG);
      const effectiveMaxSpeedKmh = effectiveStats.totalMaxSpeed;
      const effectiveAutonomyKm = effectiveStats.totalMaxAutonomy;

      const equippedAccs = currentG.equippedAccessoryIds || [];
      const hasQuantumShield = equippedAccs.includes(6); // Bouclier Quantique
      const hasStabilizers = equippedAccs.includes(3) || (currentG.upgrades?.gyroAntiFall ?? false); // Ailerons or Gyro Anti-Fall

      // 3D Accessory Mesh Visibility Update
      if (typeof helmetGroup !== 'undefined') helmetGroup.visible = equippedAccs.includes(0) || equippedAccs.includes(5);
      if (typeof gogglesGroup !== 'undefined') gogglesGroup.visible = equippedAccs.includes(1) || equippedAccs.includes(6);
      if (typeof backpackGroup !== 'undefined') backpackGroup.visible = equippedAccs.includes(2);
      if (typeof aileronGroup !== 'undefined') aileronGroup.visible = equippedAccs.includes(3) || equippedAccs.includes(4);

      // Quantum Shield Dome Visual Mesh
      if (typeof quantumShieldDome !== 'undefined') {
        quantumShieldDome.visible = hasQuantumShield && currentG.isMounted;
        if (hasQuantumShield) {
          quantumShieldDome.rotation.y += deltaSec * 1.5;
          (quantumShieldDome.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5 + Math.sin(now * 0.008) * 0.3;
        }
      }

      const isOverdriveEngaged = currentG.isMounted && !currentG.isRagdoll && (keyShift || currentG.isOverdriveActive) && (currentG.overdriveEnergy ?? 100) > 2 && currentG.currentBatteryKm > 0.2;

      // --- LED COLOR & POWER & LOW BATTERY WARNING UPDATE ---
      const isPowered = currentG.isBoardPowered ?? true;
      const batteryRatio = effectiveAutonomyKm > 0 ? Math.min(Math.max(currentG.currentBatteryKm / effectiveAutonomyKm, 0), 1) : 1;
      const isLowEnergy = batteryRatio < 0.25;

      const boardCust = currentG.boardCustomizations?.[currentG.equippedHoverboardId] || currentG.customization;
      let activeColorHex = (boardCust && boardCust.customLedColor)
        ? boardCust.customLedColor
        : equippedBoard.ledColor;
      
      _scratchActiveColor.set(activeColorHex);

      if (isPowered) {
        if (isLowEnergy && currentG.isMounted) {
          // Warning blinker between Red and Orange when battery is low on energy
          const flash = Math.sin(now * 0.015) * 0.5 + 0.5;
          if (flash > 0.5) {
            _scratchActiveColor.setHex(0xff1100);
          } else {
            _scratchActiveColor.setHex(0xff7700);
          }
        } else if (equippedBoard.animatedLed) {
          // Dynamic pulsating cyan/blue cycle for Tenza Roulis 5
          const hue = (now * 0.001) % 1;
          _scratchActiveColor.setHSL(hue, 1, 0.5);
        }
        
        ledMat.color.copy(_scratchActiveColor);
        thrusterRingMat.color.copy(_scratchActiveColor);
        ionCoreMat.color.copy(_scratchActiveColor);
        ionCoreMat.opacity = 0.65 + Math.sin(now * 0.015) * 0.25;
        groundHaloMat.color.copy(_scratchActiveColor);
        groundHaloMat.opacity = currentG.isMounted ? (0.30 + Math.sin(now * 0.008) * 0.1) : 0;

        // Headlight logic
        const headlightLevel = boardCust?.headlightLevel || 1;
        const headlightColor = boardCust?.headlightColor || '#ffffff';
        const isHeadlightOn = currentG.isHeadlightOn && currentG.isMounted && isPowered && currentG.currentBatteryKm > 0;

        headlightSpot.visible = isHeadlightOn;
        if (isHeadlightOn) {
          headlightSpot.color.set(headlightColor);
          const multipliers = [1, 1.5, 2.2, 3.2, 4.5];
          const mult = multipliers[Math.min(headlightLevel - 1, 4)];
          headlightSpot.distance = 30 * mult;
          headlightSpot.intensity = 8 * mult;
          headlightMat.color.set(headlightColor);
        } else {
          headlightMat.color.set(0x444444);
        }

        // Spin internal repulsor turbines dynamically based on engine power and board speed
        const turbineSpin = deltaSec * (12 + Math.abs(speed) * 1.5);
        frontTurbine.rotation.y += turbineSpin;
        rearTurbine.rotation.y -= turbineSpin;

        ledPointLight.color.copy(_scratchActiveColor);
        ledPointLight.intensity = isOverdriveEngaged ? 8.0 : 2.5;
        frontThruster.visible = true;
        rearThruster.visible = true;
        frontIonCore.visible = true;
        rearIonCore.visible = true;
        frontTurbine.visible = true;
        rearTurbine.visible = true;
        groundHaloDisc.visible = currentG.isMounted;
        lcdScreenMat.color.setHex(isLowEnergy ? 0xff3300 : 0x00e0ff);

        // Update chassis color based on equipped board to match the shop style!
        let bodyColorHex = 0x12131a;
        let metalness = 0.85;
        let roughness = 0.25;

        switch(currentG.equippedHoverboardId) {
          case 0: // Starter
            bodyColorHex = 0x12131a; // Dark grey
            metalness = 0.3;
            roughness = 0.7;
            break;
          case 1: // Rolars
            bodyColorHex = 0x0f172a; // Deep slate/navy
            metalness = 0.8;
            roughness = 0.2;
            break;
          case 2: // Roulons 2
            bodyColorHex = 0x1e1b4b; // Indigo/dark purple
            metalness = 0.9;
            roughness = 0.15;
            break;
          case 3: // Roulis 5
            bodyColorHex = 0x083344; // Dark cyan
            metalness = 0.95;
            roughness = 0.1;
            break;
          case 4: // Apex World Cup
            bodyColorHex = 0xca8a04; // Rich gold/bronze
            metalness = 1.0;
            roughness = 0.05;
            break;
          case 5: // Quantum Zero
            bodyColorHex = 0x310c1f; // Dark pink/magenta matter
            metalness = 0.9;
            roughness = 0.15;
            break;
          case 6: // Chronos Superluminal
            bodyColorHex = 0x064e3b; // Deep emerald
            metalness = 0.95;
            roughness = 0.1;
            break;
          case 7: // Celestial Apex Overlord
            bodyColorHex = 0x854d0e; // Deep dark gold
            metalness = 1.0;
            roughness = 0.02;
            break;
          case 8: // Nebula Singularity X
            bodyColorHex = 0x2e1065; // Cosmic violet
            metalness = 0.95;
            roughness = 0.05;
            break;
          case 9: // Cyber Phantom 4D
            bodyColorHex = 0x111827; // Stealth dark grey
            metalness = 0.7;
            roughness = 0.3;
            break;
          case 10: // Solar Flare Ultra
            bodyColorHex = 0x7c2d12; // Molten reddish-orange
            metalness = 0.9;
            roughness = 0.1;
            break;
          case 11: // Titan Godmode Genesis
            bodyColorHex = 0xf8fafc; // Bright pure white silver crystal
            metalness = 1.0;
            roughness = 0.0;
            break;
          case 12: // ULTIMATE GODMODE INFINITY
            bodyColorHex = 0x0f172a; // Indigo dark
            metalness = 1.0;
            roughness = 0.0;
            break;
          case 13: // APEX HYPERION 100K
            bodyColorHex = 0x3b0764; // Hyperion royal purple / dark obsidian
            metalness = 1.0;
            roughness = 0.0;
            break;
        }

        deckBodyMat.color.setHex(bodyColorHex);
        deckBodyMat.metalness = metalness;
        deckBodyMat.roughness = roughness;

        // Ultimate Divine Wings visibility and cool rotating/pulsating plasma animation
        const isUltimateBoard = currentG.equippedHoverboardId === 12 || currentG.equippedHoverboardId === 13 || !!equippedBoard.isUltimate;
        ultimateWingsGroup.visible = isUltimateBoard && currentG.isMounted;
        if (isUltimateBoard && currentG.isMounted) {
          leftRing.rotation.x = now * 0.003;
          rightRing.rotation.x = -now * 0.003;
          leftInnerRing.rotation.x = -now * 0.004;
          rightInnerRing.rotation.x = now * 0.004;
          
          const pulse = 0.7 + Math.sin(now * 0.01) * 0.3;
          (leftRing.material as THREE.MeshBasicMaterial).opacity = pulse * 0.9;
          (rightRing.material as THREE.MeshBasicMaterial).opacity = pulse * 0.9;
          (leftInnerRing.material as THREE.MeshBasicMaterial).opacity = pulse * 0.95;
          (rightInnerRing.material as THREE.MeshBasicMaterial).opacity = pulse * 0.95;
        }
      } else {
        ledMat.color.setHex(0x111111);
        thrusterRingMat.color.setHex(0x111111);
        headlightMat.color.setHex(0x111111);
        ionCoreMat.opacity = 0;
        groundHaloMat.opacity = 0;
        ledPointLight.intensity = 0;
        frontThruster.visible = false;
        rearThruster.visible = false;
        frontIonCore.visible = false;
        rearIonCore.visible = false;
        frontTurbine.visible = false;
        rearTurbine.visible = false;
        groundHaloDisc.visible = false;
        lcdScreenMat.color.setHex(0x111111);
        ultimateWingsGroup.visible = false;
      }

      // --- BOOST GLOW EFFECT ANIMATION ---
      if (isPowered && isOverdriveEngaged) {
        frontBoostGlow.visible = true;
        rearBoostGlow.visible = true;
        
        // Pulse opacity between 0.45 and 0.95 for realistic plasma flicker
        const pulse = 0.65 + Math.sin(now * 0.03) * 0.25;
        boostMat.opacity = pulse;
        
        // Flickering scale effect (stretching flames downwards)
        const scalePulseX = 0.95 + Math.sin(now * 0.05) * 0.1;
        const scalePulseY = 1.1 + Math.sin(now * 0.04) * 0.25;
        const scalePulseZ = 0.95 + Math.cos(now * 0.05) * 0.1;
        
        frontBoostGlow.scale.set(scalePulseX, scalePulseY, scalePulseZ);
        rearBoostGlow.scale.set(scalePulseX, scalePulseY, scalePulseZ);
        
        boostMat.color.copy(_scratchActiveColor);
      } else {
        frontBoostGlow.visible = false;
        rearBoostGlow.visible = false;
      }

      // --- DYNAMIC DAY / NIGHT LIGHTING SYSTEM ---
      const tod = currentG.timeOfDay;
      let sunIntensity = 1.0;

      if (tod >= 6 && tod < 11) {
        // Morning (06:00 - 11:00) - NYC Golden Dawn
        const t = (tod - 6) / 5;
        _scratchSkyColor.lerpColors(_colDawnA, _colDawnB, t);
        _scratchSunColor.setHex(0xfff7ed);
        sunIntensity = 0.95 + t * 0.35;
        sunLight.position.set(100, 30 + t * 120, 80);
        ambientLight.color.setHex(0xfef3c7);
        ambientLight.intensity = 0.55 + t * 0.2;
      } else if (tod >= 11 && tod < 17) {
        // Day (11:00 - 17:00) - Crystal Clear Manhattan Blue Sky
        _scratchSkyColor.setHex(0x38bdf8);
        _scratchSunColor.setHex(0xffffff);
        sunIntensity = 1.35;
        sunLight.position.set(50, 180, 30);
        ambientLight.color.setHex(0xf0f9ff);
        ambientLight.intensity = 0.75;
      } else if (tod >= 17 && tod < 20) {
        // Sunset (17:00 - 20:00) - Manhattan Golden Hour Sunset
        const t = (tod - 17) / 3;
        _scratchSkyColor.lerpColors(_colDuskA, _colDuskB, t);
        _scratchSunColor.setHex(0xf97316);
        sunIntensity = 1.1 - t * 0.7;
        sunLight.position.set(-120, 30 - t * 25, -60);
        ambientLight.color.setHex(0xc084fc);
        ambientLight.intensity = 0.45;
      } else {
        // Night (20:00 - 06:00) - Deep Blue Sapphire Manhattan Night
        _scratchSkyColor.setHex(0x070d1e);
        _scratchSunColor.setHex(0x93c5fd); // Cool Crisp Moonlight
        sunIntensity = 1.0;
        sunLight.position.set(-80, 150, -80);
        ambientLight.color.setHex(0x38bdf8);
        ambientLight.intensity = 0.75;
        hemiLight.intensity = 0.85;
      }

      scene.background = _scratchSkyColor;
      sunLight.color.copy(_scratchSunColor);
      sunLight.intensity = sunIntensity;

      // --- ANIMATE NYC STEAM PARTICLES & CROWN SPIRES ---
      if (steamParticles && steamParticles.length > 0) {
        steamParticles.forEach((sp) => {
          const pAttr = sp.geometry.attributes.position as THREE.BufferAttribute;
          const posArr = pAttr.array as Float32Array;
          for (let i = 1; i < posArr.length; i += 3) {
            posArr[i] += 1.8 * deltaSec;
            if (posArr[i] > 4.8) {
              posArr[i] = 0.2;
            }
          }
          pAttr.needsUpdate = true;
        });
      }

      if (animatedCrownSpires && animatedCrownSpires.length > 0) {
        const isNight = tod >= 20 || tod < 6;
        const beaconPulse = Math.sin(now * 0.005) > 0 ? 1 : 0.3;
        animatedCrownSpires.forEach((spire) => {
          const sMat = spire.material as THREE.MeshBasicMaterial;
          if (sMat) {
            sMat.color.setHex(isNight ? (beaconPulse > 0.5 ? 0xffffff : 0x38bdf8) : 0x38bdf8);
          }
        });
      }

      // --- WEATHER EFFECT UPDATE ---
      if (currentG.weather === 'rain') {
        rainParticles.visible = true;
        const positions = rainParticles.geometry.attributes.position.array as Float32Array;
        for (let i = 1; i < rainCount * 3; i += 3) {
          positions[i] -= 20 * deltaSec;
          if (positions[i] < 0) positions[i] = 40;
        }
        rainParticles.geometry.attributes.position.needsUpdate = true;
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.setHex(0x334155);
          scene.fog.density = 0.008;
        } else {
          scene.fog = new THREE.FogExp2(0x334155, 0.008);
        }
      } else if (currentG.weather === 'fog') {
        rainParticles.visible = false;
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.setHex(0x94a3b8);
          scene.fog.density = 0.035;
        } else {
          scene.fog = new THREE.FogExp2(0x94a3b8, 0.035);
        }
      } else {
        rainParticles.visible = false;
        const isNight = tod >= 20 || tod < 6;
        const targetDensity = isNight ? 0.0025 : 0.0035;
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.copy(_scratchSkyColor);
          scene.fog.density = targetDensity;
        } else {
          scene.fog = new THREE.FogExp2(_scratchSkyColor, targetDensity);
        }
      }

      // --- DYNAMIC STREETLIGHT NIGHT & WEATHER ILLUMINATION VIA LIGHTING MANAGER ---
      lightingManager.update(tod, currentG.weather, posX, posZ);

      // --- EFFECTIVE STATS FROM CUSTOMIZATIONS & ACCESSORIES (already declared at top of loop) ---

      // --- ANIMATE 3D WAYPOINT BEACON & GUIDANCE ARROW ---
      if (currentG.pinnedWaypoint) {
        waypointGroup.position.set(currentG.pinnedWaypoint.x, 0, currentG.pinnedWaypoint.z);
        waypointGroup.visible = true;
        diamondMesh.rotation.y += 2.0 * deltaSec;
        diamondMesh.position.y = 6 + Math.sin(now * 0.004) * 0.6;
        ringMesh.rotation.z += 1.0 * deltaSec;

        // Orient 3D Navigation Arrow above player towards waypoint
        navArrowGroup.visible = true;
        const targetAngle = Math.atan2(
          currentG.pinnedWaypoint.x - posX,
          currentG.pinnedWaypoint.z - posZ
        );
        // Arrow is attached to playerGroup (which has rotation.y = rotationAngle)
        navArrowGroup.rotation.y = targetAngle - rotationAngle;
        navArrowGroup.position.y = 3.2 + Math.sin(now * 0.006) * 0.2; // Hover effect

        // Update 3D Ground Path Line
        navPathLine.visible = true;
        const positions = navPathLine.geometry.attributes.position.array as Float32Array;
        positions[0] = posX;
        positions[1] = posY + 0.2;
        positions[2] = posZ;
        positions[3] = currentG.pinnedWaypoint.x;
        positions[4] = 0.2;
        positions[5] = currentG.pinnedWaypoint.z;
        navPathLine.geometry.attributes.position.needsUpdate = true;
        navPathLine.computeLineDistances();
      } else {
        waypointGroup.visible = false;
        navArrowGroup.visible = false;
        navPathLine.visible = false;
      }

      // --- ANIMATE 3D NPCS & PROXIMITY DETECTION ---
      let closeNpc: NPCData | null = null;
      let minNpcDist = 14.0; // Slightly expanded 14m interaction zone

      animatedNpcs.forEach((item) => {
        item.headBadge.rotation.y += 1.8 * deltaSec;
        item.headBadge.position.y = Math.sin(now * 0.003 + item.npc.position.x) * 0.1;

        item.lightBeam.rotation.y += 0.5 * deltaSec;
        item.groundRing.rotation.z += 0.8 * deltaSec;
        if (item.lightBeam.material) {
          (item.lightBeam.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(now * 0.004 + item.npc.position.x) * 0.08;
        }

        // Turn towards player when within 20 meters
        const distToPlayer = Math.hypot(posX - item.npc.position.x, posZ - item.npc.position.z);
        if (distToPlayer < 20.0) {
          const dx = posX - item.npc.position.x;
          const dz = posZ - item.npc.position.z;
          item.group.rotation.y = Math.atan2(dx, dz);
        }

        // Show animated 3D 'Press E to Talk' prompt billboard above NPC head when within 14 meters
        if (distToPlayer < 14.0) {
          item.talkPromptSprite.visible = true;
          const pulse = 1.0 + 0.08 * Math.sin(now * 0.008);
          item.talkPromptSprite.scale.set(4.2 * pulse, 1.2 * pulse, 1);
          item.talkPromptSprite.position.y = 4.4 + Math.sin(now * 0.005) * 0.12;
        } else {
          item.talkPromptSprite.visible = false;
        }

        if (distToPlayer < minNpcDist) {
          minNpcDist = distToPlayer;
          closeNpc = item.npc;
        }
      });
      nearestNpcRef.current = closeNpc;

      // --- REALISTIC NYC VEHICLES TRAFFIC UPDATE & 0-DAMAGE SPATIAL HONK COLLISIONS ---
      const maxTraffic = Math.max(12, currentG.maxNpcTraffic ?? 18);

      while (trafficNpcList.length < maxTraffic) {
        const cfg = VEHICLE_CONFIGS[trafficNpcList.length % VEHICLE_CONFIGS.length];
        const v = createCityVehicleMesh(cfg.type, cfg.colorHex);
        const spawn = getRandomCitySpawnRightLane();

        v.group.position.set(spawn.x, 0, spawn.z);
        v.group.rotation.y = spawn.heading;
        scene.add(v.group);

        trafficNpcList.push({
          id: Date.now() + Math.random(),
          vehicleType: cfg.type,
          group: v.group,
          headlightMeshes: v.headlightMeshes,
          brakeLightMeshes: v.brakeLightMeshes,
          roofLightMesh: v.roofLightMesh,
          honkSprite: v.honkSprite,
          x: spawn.x,
          z: spawn.z,
          rotation: spawn.heading,
          speed: 10.0 + Math.random() * 4.0,
          targetSpeed: 12.0,
          lastIntersectionKey: spawn.intersectionKey,
          isHonking: false,
          honkTimerSec: 0,
          bodyColorHex: cfg.colorHex,
        });
      }

      while (trafficNpcList.length > maxTraffic) {
        const removed = trafficNpcList.pop();
        if (removed) {
          scene.remove(removed.group);
        }
      }

      for (let i = 0; i < trafficNpcList.length; i++) {
        const tNpc = trafficNpcList[i];
        const distToPlayer = Math.hypot(posX - tNpc.x, posZ - tNpc.z);

        // Distance Culling Optimization: hide distant vehicle meshes beyond 160m (or 130m in light mode)
        const maxDrawDistance = (currentG.performanceMode || 'light') === 'light' ? 140 : 220;
        tNpc.group.visible = distToPlayer <= maxDrawDistance;

        // If paused, skip movement and logic calculations for vehicles
        if (isPausedRef.current) {
          continue;
        }

        // 1. Honking State (5 Seconds Honk when bumped by player)
        if (tNpc.isHonking) {
          tNpc.honkTimerSec -= deltaSec;
          tNpc.speed = 0;
          tNpc.honkSprite.visible = true;

          // Hazard Flash Blinking (Headlights & Taillights & Roof Sirens)
          const hazardBlink = Math.sin(now * 0.025) > 0;
          tNpc.headlightMeshes.forEach((hl) => {
            (hl.material as THREE.MeshBasicMaterial).color.setHex(hazardBlink ? 0xffea00 : 0x222222);
          });
          tNpc.brakeLightMeshes.forEach((bl) => {
            (bl.material as THREE.MeshBasicMaterial).color.setHex(hazardBlink ? 0xff0000 : 0x330000);
          });
          if (tNpc.roofLightMesh) {
            (tNpc.roofLightMesh.material as THREE.MeshBasicMaterial).color.setHex(hazardBlink ? 0x00f0ff : 0xff0044);
          }

          if (tNpc.honkTimerSec <= 0) {
            tNpc.isHonking = false;
            tNpc.honkSprite.visible = false;
            // Restore steady lights
            tNpc.headlightMeshes.forEach((hl) => {
              (hl.material as THREE.MeshBasicMaterial).color.setHex(0xffffff);
            });
            tNpc.brakeLightMeshes.forEach((bl) => {
              (bl.material as THREE.MeshBasicMaterial).color.setHex(0xef4444);
            });
          }
          continue;
        }

        const headingAngle = tNpc.rotation;

        // 2. Obstacle & Preceding Traffic Detection
        let obstacleAhead = false;
        const playerRelX = posX - tNpc.x;
        const playerRelZ = posZ - tNpc.z;
        const dotPlayer = playerRelX * Math.sin(headingAngle) + playerRelZ * Math.cos(headingAngle);

        if (distToPlayer < 14.0 && dotPlayer > 0.6) {
          obstacleAhead = true;
        }

        for (let j = 0; j < trafficNpcList.length; j++) {
          if (i === j) continue;
          const other = trafficNpcList[j];
          const distOther = Math.hypot(other.x - tNpc.x, other.z - tNpc.z);
          const otherRelX = other.x - tNpc.x;
          const otherRelZ = other.z - tNpc.z;
          const dotOther = otherRelX * Math.sin(headingAngle) + otherRelZ * Math.cos(headingAngle);

          if (distOther < 12.0 && dotOther > 0.6) {
            obstacleAhead = true;
            break;
          }
        }

        tNpc.targetSpeed = obstacleAhead ? 0 : 12.5;
        tNpc.speed += (tNpc.targetSpeed - tNpc.speed) * Math.min(1.0, deltaSec * 3.0);

        // 3. Move along lane
        tNpc.x += Math.sin(headingAngle) * tNpc.speed * deltaSec;
        tNpc.z += Math.cos(headingAngle) * tNpc.speed * deltaSec;
        tNpc.group.position.set(tNpc.x, 0, tNpc.z);
        tNpc.group.rotation.y = headingAngle;

        // 4. Urban Grid Intersections Navigation (60m Grid) - Strictly in City Only
        const nix = Math.round(tNpc.x / 60) * 60;
        const niz = Math.round(tNpc.z / 60) * 60;
        const distToIntersection = Math.hypot(tNpc.x - nix, tNpc.z - niz);
        const ixKey = `${nix}_${niz}`;

        // Perimeter guard: If vehicle reached or exceeded urban limit (360m), turn inward immediately
        if (Math.abs(tNpc.x) > CITY_URBAN_MAX + 10 || Math.abs(tNpc.z) > CITY_URBAN_MAX + 10) {
          const angleToCenter = Math.atan2(-tNpc.x, -tNpc.z);
          tNpc.rotation = Math.round(angleToCenter / (Math.PI / 2)) * (Math.PI / 2);
          tNpc.x = Math.max(-CITY_URBAN_MAX, Math.min(CITY_URBAN_MAX, tNpc.x));
          tNpc.z = Math.max(-CITY_URBAN_MAX, Math.min(CITY_URBAN_MAX, tNpc.z));
        }

        if (distToIntersection < 7.5 && ixKey !== tNpc.lastIntersectionKey) {
          tNpc.lastIntersectionKey = ixKey;

          if (Math.abs(nix) >= CITY_URBAN_MAX || Math.abs(niz) >= CITY_URBAN_MAX) {
            // Force vehicle to turn towards the city interior when reaching boundary avenue
            let targetAngle = Math.atan2(-nix, -niz);
            tNpc.rotation = Math.round(targetAngle / (Math.PI / 2)) * (Math.PI / 2);
          } else {
            // Realistic NYC city intersection turns: 60% straight, 20% left, 20% right
            const rnd = Math.random();
            if (rnd < 0.20) {
              tNpc.rotation += Math.PI / 2; // Turn Left
            } else if (rnd < 0.40) {
              tNpc.rotation -= Math.PI / 2; // Turn Right
            }
          }

          while (tNpc.rotation > Math.PI) tNpc.rotation -= Math.PI * 2;
          while (tNpc.rotation < -Math.PI) tNpc.rotation += Math.PI * 2;

          // Align to right-hand driving lane (+3.8m)
          tNpc.x = nix + Math.cos(tNpc.rotation) * 3.8;
          tNpc.z = niz - Math.sin(tNpc.rotation) * 3.8;
        }

        // 5. VEHICLE COLLISION WITH PLAYER (0 DÉGÂT + 5-SECONDE SPATIAL CAR HORN)
        if (distToPlayer < 2.3) {
          // Rebound Impulse: Gently bump player away from car chassis
          const pushAngle = Math.atan2(posX - tNpc.x, posZ - tNpc.z);
          posX = tNpc.x + Math.sin(pushAngle) * 2.5;
          posZ = tNpc.z + Math.cos(pushAngle) * 2.5;
          speed = Math.max(-3.0, speed * -0.3); // Rebound bounce

          // Trigger 5-Second Spatial Car Horn & Hazard State
          if (!tNpc.isHonking) {
            tNpc.isHonking = true;
            tNpc.honkTimerSec = 5.0;
            tNpc.speed = 0;
            tNpc.honkSprite.visible = true;

            // Play 3D Spatial NYC Car Horn originating precisely from the vehicle
            audioEngine.playSpatialCarHorn(tNpc.x, 0.8, tNpc.z, posX, posY, posZ, 5.0);

            // Friendly zero-damage notification
            setGameState((prev) => ({
              ...prev,
              autopilotStatusMsg: "🚗 BUMP ! Vous avez heurté un véhicule — Le conducteur klaxonne pendant 5s ! (0 Dégât subit)",
            }));
          }
        }
      }

      // --- BALANCE & REALISTIC GYROSCOPIC PHYSICS ---
      let targetPitch = 0;
      let targetRoll = 0;

      // Hoverboard is exclusively steered via mouse buttons (Left/Right Clic) and mouse movement
      const isLeftActive = currentG.isMounted ? leftButtonDown : (leftButtonDown || keyLeft);
      const isRightActive = currentG.isMounted ? (rightButtonDown && !keyCtrl) : ((rightButtonDown && !keyCtrl) || keyRight);
      const isNeitherActive = !isLeftActive && !isRightActive;

      // --- OVERDRIVE SPEED BOOST & ENERGY DISCHARGE MECHANIC ---
      const currentEnergy = currentG.overdriveEnergy ?? 100;
      const isOverdriveRequested = keyShift || currentG.isOverdriveActive;
      const canOverdrive = isOverdriveEngaged;

      // Driving Modes logic (ECO, STANDARD, SPORT)
      const driveMode = currentG.drivingMode || 'standard';
      let modeAccelMult = 1.0;
      let modeBrakeMult = 1.0;
      let modeMaxSpeedMult = 1.0;
      let modeBatteryDrainMult = 1.0;

      if (driveMode === 'eco') {
        modeAccelMult = 0.6; // Accélération plus douce
        modeBrakeMult = 0.8;
        modeMaxSpeedMult = 0.85;
        modeBatteryDrainMult = 0.75; // Économise 25% de batterie (autonomie étendue)
      } else if (driveMode === 'sport') {
        modeAccelMult = 1.6; // Accélération vive
        modeBrakeMult = 1.8; // Freine plus rapidement
        modeMaxSpeedMult = 1.25; // Mets l'hoverboard au maximum !
        modeBatteryDrainMult = 1.25; // Consomme 25% de batterie en plus
      }

      let effectiveMaxSpeedWithBoost = effectiveMaxSpeedKmh * modeMaxSpeedMult;
      const boardCust2 = currentG.boardCustomizations?.[currentG.equippedHoverboardId] || currentG.customization;
      const customGlow = boardCust2?.thrusterGlow || 'standard';
      const boostMultiplier = customGlow === 'cosmic_tachyon' ? 3.0 : customGlow === 'antimatter_gold' ? 2.6 : 2.2;

      if (isOverdriveEngaged) {
        effectiveMaxSpeedWithBoost *= boostMultiplier; // +120% to +200% max speed boost during Overdrive!
      }

      let energyDrainRate = 22; // Lasts ~4.5s
      let energyRechargeRate = 35; // Recharges in ~3s
      if (customGlow === 'cosmic_tachyon') { energyDrainRate = 14; energyRechargeRate = 50; }
      else if (customGlow === 'antimatter_gold') { energyDrainRate = 17; energyRechargeRate = 42; }
      else if (customGlow === 'overdrive_vortex') { energyDrainRate = 20; energyRechargeRate = 38; }

      let nextOverdriveEnergy = currentEnergy;
      if (isOverdriveEngaged) {
        nextOverdriveEnergy = Math.max(0, currentEnergy - deltaSec * energyDrainRate);
      } else {
        nextOverdriveEnergy = Math.min(100, currentEnergy + deltaSec * energyRechargeRate);
      }

      // Parked Energy Depletion (handled cleanly in main loop state update)
      if (isPowered && !currentG.isMounted && currentG.currentBatteryKm > 0) {
        // Minimal standby indicator draw
      }

      // Throttle Lever / WASD / Overdrive acceleration (only if mounted and powered)
      if (currentG.isMounted && !currentG.isRagdoll) {
        let maxSpeedMs = effectiveMaxSpeedWithBoost / 3.6;
        if (currentG.isCruiseControlOn || currentG.isAutopilotOn) {
          maxSpeedMs = Math.max(maxSpeedMs, (currentG.cruiseSpeedKmh || 25) / 3.6);
        }
        const targetThrottleSpeed = maxSpeedMs * ((currentG.throttlePercent ?? 0) / 100);

        // Adaptive Cruise Control (ACC) Radar Range Calculation
        const currentBoard = HOVERBOARD_MODELS[currentG.equippedHoverboardId] || HOVERBOARD_MODELS[0];
        let accSpeedLimitMs = maxSpeedMs;
        const accTier = currentBoard.accTier || 'none';
        
        // ACC radar is active during Cruise Control / Autopilot or when an obstacle is directly ahead (< 1.2m lane width)
        if (accTier !== 'none' && buildingColliders.length > 0 && (currentG.isCruiseControlOn || currentG.isAutopilotOn)) {
          const userSafetyDist = currentG.autopilotSafetyDistance ?? 20.0;
          const accDetectDist = accTier === 'advanced' ? Math.max(30.0, userSafetyDist) : userSafetyDist;
          let nearestObjDist = 999.0;
          
          const forwardX = Math.sin(rotationAngle);
          const forwardZ = Math.cos(rotationAngle);

          for (const col of buildingColliders) {
            const dx = col.bx - posX;
            const dz = col.bz - posZ;
            const dot = dx * forwardX + dz * forwardZ;
            if (dot > 0 && dot < accDetectDist) {
              const perpDist = Math.abs(-dx * forwardZ + dz * forwardX);
              if (perpDist < 1.2) { // Strictly narrow lane cone directly ahead
                if (dot < nearestObjDist) {
                  nearestObjDist = dot;
                }
              }
            }
          }

          if (nearestObjDist < accDetectDist) {
            const safetyRatio = Math.max(0, (nearestObjDist - 2.0) / (accDetectDist - 2.0));
            accSpeedLimitMs = Math.min(accSpeedLimitMs, maxSpeedMs * safetyRatio);
          }
        }

        // Autopilot Steering & Highway/City Navigation
        if (currentG.isAutopilotOn) {
          const apModule = currentG.autopilotModules?.[currentG.equippedHoverboardId] || 'basic';
          const isOnHighway = isPositionOnHighway(posX, posZ) || Math.abs(posX) > 560 || Math.abs(posZ) > 560;

          if (isOnHighway) {
            // Highway speed regulation: cruise up to 110-130 km/h
            const highwayCruiseLimit = Math.max(80, Math.min(130, currentG.cruiseSpeedKmh || 110));
            maxSpeedMs = Math.min(maxSpeedMs, highwayCruiseLimit / 3.6);

            const route = currentG.autopilotRoute || [];
            let routeIdx = currentG.autopilotRouteIndex || 0;

            if (currentG.pinnedWaypoint && route.length > 0) {
              if (routeIdx >= route.length) {
                // Reached final destination!
                audioEngine.playAutopilotStop();
                setGameState((prev) => ({
                  ...prev,
                  pinnedWaypoint: null,
                  autopilotRoute: [],
                  autopilotRouteIndex: 0,
                  isAutopilotOn: false,
                  isCruiseControlOn: false,
                  throttlePercent: 0,
                  autopilotStatusMsg: "🎯 DESTINATION GPS ATTEINTE ! Autopilot désactivé.",
                }));
              } else {
                const checkpoint = route[routeIdx];
                const dx = checkpoint.x - posX;
                const dz = checkpoint.z - posZ;
                const distToCheckpoint = Math.hypot(dx, dz);

                if (distToCheckpoint < 12.0) {
                  const nextIdx = routeIdx + 1;
                  if (nextIdx >= route.length) {
                    audioEngine.playAutopilotStop();
                    setGameState((prev) => ({
                      ...prev,
                      pinnedWaypoint: null,
                      autopilotRoute: [],
                      autopilotRouteIndex: 0,
                      isAutopilotOn: false,
                      isCruiseControlOn: false,
                      throttlePercent: 0,
                      autopilotStatusMsg: "🎯 DESTINATION GPS ATTEINTE ! Autopilot désactivé.",
                    }));
                  } else {
                    audioEngine.playChime();
                    setGameState((prev) => ({
                      ...prev,
                      autopilotRouteIndex: nextIdx,
                      autopilotStatusMsg: `🛣️ Autopilot Autoroute: Étape ${nextIdx}/${route.length - 1}`,
                    }));
                  }
                } else {
                  const targetAngle = Math.atan2(dx, dz);
                  let angleDiff = targetAngle - rotationAngle;
                  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
                  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
                  rotationAngle += angleDiff * Math.min(1.0, 4.0 * deltaSec);
                }
              }
            } else {
              // Free-roam Highway Autopilot: continuous perimeter loop without any cuts
              const curS = getHighwayS(posX, posZ);
              const laneOffset = currentG.highwayLane === 'left' ? 5.5 : -5.5;
              const targetPt = getHighwayPointAtS(curS + 28, laneOffset);

              const dx = targetPt.x - posX;
              const dz = targetPt.z - posZ;
              const targetAngle = Math.atan2(dx, dz);

              let angleDiff = targetAngle - rotationAngle;
              while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
              while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
              rotationAngle += angleDiff * Math.min(1.0, 4.5 * deltaSec);
            }
          } else {
            // City speed regulation: capped at 50 km/h for urban safety
            maxSpeedMs = Math.min(maxSpeedMs, 50 / 3.6);

            const effectiveBoundLimit = CITY_SIZE / 2;
            const distToXBound = effectiveBoundLimit - Math.abs(posX);
            const distToZBound = effectiveBoundLimit - Math.abs(posZ);
            const minBoundDist = Math.min(distToXBound, distToZBound);

            // Right-hand lane offset helper (+3.5m to the right side of the road along movement angle)
            const getRightLaneOffset = (heading: number, laneOffset: number = 3.5) => {
              return {
                x: -Math.cos(heading) * laneOffset,
                z: Math.sin(heading) * laneOffset,
              };
            };

            // GPS Target Auto-Navigation along the pre-planned route
            const route = currentG.autopilotRoute || [];
            let routeIdx = currentG.autopilotRouteIndex || 0;

            if (currentG.pinnedWaypoint && route.length > 0) {
              if (routeIdx >= route.length) {
                // Reached final destination!
                audioEngine.playAutopilotStop();
                setGameState((prev) => ({
                  ...prev,
                  pinnedWaypoint: null,
                  autopilotRoute: [],
                  autopilotRouteIndex: 0,
                  isAutopilotOn: false,
                  isCruiseControlOn: false,
                  throttlePercent: 0,
                  autopilotStatusMsg: "🎯 DESTINATION GPS ATTEINTE ! Autopilot désactivé — Arrêt du hoverboard (2s)...",
                }));
              } else {
                const checkpoint = route[routeIdx];

                // Calculate road direction for this checkpoint segment
                let segDx = 0;
                let segDz = 0;
                if (routeIdx < route.length - 1) {
                  const nextPt = route[routeIdx + 1];
                  segDx = nextPt.x - checkpoint.x;
                  segDz = nextPt.z - checkpoint.z;
                } else {
                  const prevPt = routeIdx > 0 ? route[routeIdx - 1] : { x: posX, z: posZ };
                  segDx = checkpoint.x - prevPt.x;
                  segDz = checkpoint.z - prevPt.z;
                }

                const segAngle = Math.hypot(segDx, segDz) > 0.1 ? Math.atan2(segDx, segDz) : rotationAngle;
                const segRoadAngle = Math.round(segAngle / (Math.PI / 2)) * (Math.PI / 2);
                const laneOffset = getRightLaneOffset(segRoadAngle, 3.5);

                // Target coordinate in the RIGHT-HAND LANE
                const targetX = checkpoint.x + laneOffset.x;
                const targetZ = checkpoint.z + laneOffset.z;

                const dx = targetX - posX;
                const dz = targetZ - posZ;
                const distToCheckpoint = Math.hypot(dx, dz);

                if (distToCheckpoint < 8.0) {
                  // If it is the final checkpoint, trigger target reached, else advance!
                  const nextIdx = routeIdx + 1;
                  if (nextIdx >= route.length) {
                    audioEngine.playAutopilotStop();
                    setGameState((prev) => ({
                      ...prev,
                      pinnedWaypoint: null,
                      autopilotRoute: [],
                      autopilotRouteIndex: 0,
                      isAutopilotOn: false,
                      isCruiseControlOn: false,
                      throttlePercent: 0,
                      autopilotStatusMsg: "🎯 DESTINATION GPS ATTEINTE ! Autopilot désactivé — Arrêt du hoverboard (2s)...",
                    }));
                  } else {
                    audioEngine.playChime();
                    setGameState((prev) => ({
                      ...prev,
                      autopilotRouteIndex: nextIdx,
                      autopilotStatusMsg: `🤖 Autopilot: Étape ${nextIdx}/${route.length - 1} franchie.`,
                    }));
                  }
                } else {
                  // Steer towards right-lane target point smoothly so turns arc cleanly into the right lane
                  const targetAngle = Math.atan2(dx, dz);

                  let angleDiff = targetAngle - rotationAngle;
                  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
                  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

                  rotationAngle += angleDiff * Math.min(1.0, 4.0 * deltaSec);
                }
              }
            } else {
              // No pinned waypoint, or route is empty: free-roam autopilot in right lane
              const roadAngle = Math.round(rotationAngle / (Math.PI / 2)) * (Math.PI / 2);
              let angleDiff = roadAngle - rotationAngle;
              while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
              while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
              rotationAngle += angleDiff * Math.min(1.0, 4.0 * deltaSec);

              // Gentle right-lane lateral positioning while driving straight
              const freeLaneOffset = getRightLaneOffset(roadAngle, 3.5);
              if (Math.abs(Math.sin(roadAngle)) > 0.5) {
                // Moving East or West: align Z position to right lane
                const rz = Math.round(posZ / 60) * 60;
                const targetZ = rz + freeLaneOffset.z;
                posZ += (targetZ - posZ) * Math.min(1.0, 4.0 * deltaSec);
              } else {
                // Moving North or South: align X position to right lane
                const rx = Math.round(posX / 60) * 60;
                const targetX = rx + freeLaneOffset.x;
                posX += (targetX - posX) * Math.min(1.0, 4.0 * deltaSec);
              }

              // Turn queue logic at intersection (keeping in right-hand lane throughout the turn)
              if (currentG.autopilotQueuedTurn) {
                const ix = Math.round(posX / 60) * 60;
                const iz = Math.round(posZ / 60) * 60;
                const distToIntersection = Math.hypot(ix - posX, iz - posZ);

                if (distToIntersection < 12.0) {
                  // At the intersection! Execute the turn into the new street's right lane.
                  const turn = currentG.autopilotQueuedTurn;
                  audioEngine.playChime();

                  const newRoadAngle = turn === 'left' ? roadAngle + Math.PI / 2 : roadAngle - Math.PI / 2;
                  const turnOffset = getRightLaneOffset(newRoadAngle, 3.5);

                  // Transition directly into the right-hand lane of the target street
                  posX = ix + turnOffset.x;
                  posZ = iz + turnOffset.z;
                  rotationAngle = newRoadAngle;

                  // Clear queue
                  setGameState((prev) => ({
                    ...prev,
                    autopilotQueuedTurn: null,
                    autopilotStatusMsg: `🤖 Autopilot: Virage à ${turn === 'left' ? 'GAUCHE' : 'DROITE'} effectué !`,
                  }));
                }
              }
            }

            if (apModule === 'pro') {
              if (minBoundDist < 30.0) {
                rotationAngle += (Math.PI / 2) * deltaSec * 1.8;
              }
            } else {
              if (minBoundDist < 35.0 && minBoundDist >= 15.0) {
                const secLeft = Math.max(1, Math.ceil(minBoundDist / 2));
                setGameState((prev) => ({
                  ...prev,
                  autopilotWarningSec: secLeft,
                  autopilotStatusMsg: `⚠️ Autopilot: Bordure proche (${Math.round(minBoundDist)}m) - Auto-virage dans ${secLeft}s !`,
                }));
              } else if (minBoundDist < 15.0) {
                rotationAngle += (Math.PI / 2) * deltaSec * 2.2;
              }
            }
          }
        }

        if (isPowered && currentG.currentBatteryKm > 0) {
          if (isOverdriveEngaged) {
            const accelRate = 24.0 * modeAccelMult;
            const targetBoostSpeed = Math.min(accSpeedLimitMs, maxSpeedMs * boostMultiplier);
            if (speed < targetBoostSpeed) {
              speed = Math.min(speed + accelRate * deltaSec * 8, targetBoostSpeed);
            } else if (speed > targetBoostSpeed) {
              speed = Math.max(speed - accelRate * deltaSec * 8, targetBoostSpeed);
            }
          } else if (currentG.isCruiseControlOn) {
            // Cruise control maintains target cruise speed smoothly, capped by ACC
            const cruiseTargetKmh = currentG.cruiseSpeedKmh || 25;
            const targetCruiseMs = Math.min(accSpeedLimitMs, cruiseTargetKmh / 3.6);
            const diff = targetCruiseMs - speed;
            if (Math.abs(diff) > 0.02) {
              speed += Math.sign(diff) * Math.min(Math.abs(diff), 4.0 * deltaSec * 8);
            } else {
              speed = targetCruiseMs;
            }
          } else if ((currentG.throttlePercent ?? 0) !== 0) {
            const targetSpeed = Math.min(accSpeedLimitMs, maxSpeedMs * ((currentG.throttlePercent ?? 0) / 100));
            if (speed < targetSpeed) {
              speed = Math.min(speed + 6.0 * modeAccelMult * deltaSec * 8, targetSpeed);
            } else if (speed > targetSpeed) {
              speed = Math.max(speed - 6.0 * modeBrakeMult * deltaSec * 8, targetSpeed);
            }
          } else if ((currentG.throttlePercent ?? 0) === 0) {
            speed *= (1 - 1.2 * deltaSec);
            if (Math.abs(speed) < 0.1) speed = 0;
          }
        } else {
          speed *= (1 - 3.0 * deltaSec);
        }
      }

      // Dynamic Camera FOV Speed Warp during Overdrive
      const targetFov = isOverdriveEngaged ? 74 : 60;
      if (Math.abs(camera.fov - targetFov) > 0.2) {
        camera.fov += (targetFov - camera.fov) * (0.08 * 60 * deltaSec);
        camera.updateProjectionMatrix();
      }

      // Thruster surge effect
      if (isOverdriveEngaged) {
        ledPointLight.intensity = 8.0;
        rearThruster.scale.set(1.8, 1.8, 2.5);
        frontThruster.scale.set(1.8, 1.8, 2.5);
      } else {
        ledPointLight.intensity = 2.5;
        rearThruster.scale.set(1, 1, 1);
        frontThruster.scale.set(1, 1, 1);
      }

      // --- PHYSICS & BOUNDARY CALCULATIONS ---
      const isOnHighwayBoundary = Math.abs(posX) > 580 || Math.abs(posZ) > 580;
      const currentBoundLimit = isOnHighwayBoundary ? 700 : CITY_SIZE / 2;
      const distToXBoundary = currentBoundLimit - Math.abs(posX);
      const distToZBoundary = currentBoundLimit - Math.abs(posZ);
      const minBoundaryDist = Math.max(0, Math.min(distToXBoundary, distToZBoundary));
      const isBoundaryAlert = minBoundaryDist < 25;
      const isNearWall = minBoundaryDist < 6.0;

      const autoFallSetting = currentG.physicsDebug?.autoFallOnCollision ?? true;

      if (currentG.isMounted) {
        const isGyroActive = currentG.isGyroEnabled ?? true;

        const speedKmh = Math.abs(speed) * 3.6;
        const currentHealth = currentG.boardHealth ?? 100;
        const emergencyEjectEnabled = currentG.physicsDebug?.emergencyAutoEject ?? true;

        // Emergency auto-eject if health < 5% and enabled
        if (emergencyEjectEnabled && currentHealth < 5 && currentG.isMounted && !currentG.isRagdoll) {
          setGameState((prev) => ({
            ...prev,
            isMounted: false,
            isRagdoll: false,
          }));
          audioEngine.playBuzzer();
        }

        const isIndestructible = (currentG.equippedHoverboardId ?? 0) === 12 || (currentG.equippedHoverboardId ?? 0) === 13 || !!equippedBoard.isIndestructible;

        // Worn board instability: when health is low (< 40%), even with gyro active, there is a chance of losing balance and falling if speeding
        const rawInstability = currentHealth < 40 && speedKmh > 12.0 ? (1 - currentHealth / 40) * 0.02 : 0;
        const wornInstabilityChance = hasStabilizers ? rawInstability * 0.25 : rawInstability;
        const gyroDisabledTime = currentG.gyroDisabledTimestamp ?? 0;
        const gracePeriodActive = performance.now() - gyroDisabledTime < 3000;
        const manualFallTrigger = !isGyroActive && speedKmh > 8.0 && (!leftButtonDown && !rightButtonDown) && !gracePeriodActive;
        const wornFallTrigger = !hasQuantumShield && !isIndestructible && ((isGyroActive && Math.random() < wornInstabilityChance) || manualFallTrigger);

        // When Gyro is OFF or worn instability triggered: Player falls! (Protected if Quantum Shield is active)
        if (!currentG.isRagdoll && wornFallTrigger) {
          setGameState((prev) => {
            const equippedId = prev.equippedHoverboardId ?? 0;
            const bDef = HOVERBOARD_MODELS[equippedId] || HOVERBOARD_MODELS[0];
            const isIndestructibleBoard = bDef.isIndestructible || equippedId === 12 || equippedId === 13;
            const isReinforced = prev.upgrades?.reinforcedChassis;
            const damageAmount = isIndestructibleBoard ? 0 : (isReinforced ? 2.5 : 5.0);

            const currentParts = isIndestructibleBoard
              ? { thruster: 100, levitation: 100, coupling: 100 }
              : (prev.hoverboardConditions?.[equippedId] ?? prev.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 });
            const newThruster = isIndestructibleBoard ? 100 : Math.max(0, currentParts.thruster - damageAmount);
            const newLevitation = isIndestructibleBoard ? 100 : Math.max(0, currentParts.levitation - damageAmount);
            const newCoupling = isIndestructibleBoard ? 100 : Math.max(0, currentParts.coupling - damageAmount);
            const newParts = { thruster: newThruster, levitation: newLevitation, coupling: newCoupling };
            const newHealth = isIndestructibleBoard ? 100 : Math.round((newThruster + newLevitation + newCoupling) / 3);

            const updatedConditions = { ...(prev.hoverboardConditions || {}), [equippedId]: newParts };
            const updatedHealths = { ...(prev.hoverboardHealths || {}), [equippedId]: newHealth };

            const newLossCount = (prev.balanceLossCount ?? 0) + 1;
            const maxThreshold = prev.upgrades?.gyroAntiFall ? 25 : 15;

            const reachedMaxFalls = newLossCount >= maxThreshold;
            const isBroken = newHealth <= 0;
            const shouldDismount = reachedMaxFalls || isBroken;

            if (shouldDismount) {
              audioEngine.playBuzzer();
            } else {
              audioEngine.playFallSound();
            }

            return {
              ...prev,
              isRagdoll: !shouldDismount && !isIndestructibleBoard,
              isMounted: shouldDismount ? false : prev.isMounted,
              balanceLossCount: reachedMaxFalls ? 0 : newLossCount,
              boardHealth: newHealth,
              partsCondition: newParts,
              hoverboardConditions: updatedConditions,
              hoverboardHealths: updatedHealths,
            };
          });
          ragdollTimeRemaining = 2.8;
        }

        // Crash fall on wall or boundary impact at high speed
        if (!currentG.isRagdoll && isNearWall && Math.abs(speed) > 4.0 && autoFallSetting && !isIndestructible) {
          setGameState((prev) => {
            const equippedId = prev.equippedHoverboardId ?? 0;
            const bDef = HOVERBOARD_MODELS[equippedId] || HOVERBOARD_MODELS[0];
            const isIndestructibleBoard = bDef.isIndestructible || equippedId === 12 || equippedId === 13;
            const isReinforced = prev.upgrades?.reinforcedChassis;
            const damageAmount = isIndestructibleBoard ? 0 : (isReinforced ? 6.0 : 12.0);

            const currentParts = isIndestructibleBoard
              ? { thruster: 100, levitation: 100, coupling: 100 }
              : (prev.hoverboardConditions?.[equippedId] ?? prev.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 });
            const newThruster = isIndestructibleBoard ? 100 : Math.max(0, currentParts.thruster - damageAmount);
            const newLevitation = isIndestructibleBoard ? 100 : Math.max(0, currentParts.levitation - damageAmount);
            const newCoupling = isIndestructibleBoard ? 100 : Math.max(0, currentParts.coupling - damageAmount);
            const newParts = { thruster: newThruster, levitation: newLevitation, coupling: newCoupling };
            const newHealth = isIndestructibleBoard ? 100 : Math.round((newThruster + newLevitation + newCoupling) / 3);

            const updatedConditions = { ...(prev.hoverboardConditions || {}), [equippedId]: newParts };
            const updatedHealths = { ...(prev.hoverboardHealths || {}), [equippedId]: newHealth };

            const newLossCount = (prev.balanceLossCount ?? 0) + 1;
            const maxThreshold = prev.upgrades?.gyroAntiFall ? 25 : 15;

            const reachedMaxFalls = newLossCount >= maxThreshold;
            const isBroken = newHealth <= 0;
            const shouldDismount = reachedMaxFalls || isBroken;

            if (shouldDismount) {
              audioEngine.playBuzzer();
            } else {
              audioEngine.playFallSound();
            }

            return {
              ...prev,
              isRagdoll: !shouldDismount && !isIndestructibleBoard,
              isMounted: shouldDismount ? false : prev.isMounted,
              balanceLossCount: reachedMaxFalls ? 0 : newLossCount,
              boardHealth: newHealth,
              partsCondition: newParts,
              hoverboardConditions: updatedConditions,
              hoverboardHealths: updatedHealths,
            };
          });
          ragdollTimeRemaining = 2.8;
        }

        if (currentG.isRagdoll) {
          ragdollTimeRemaining -= deltaSec;
          // Character tumbles sideways
          characterGroup.rotation.z = Math.PI / 2;
          characterGroup.position.x = 0.6;
          speed *= 0.90; // Friction slows player down

          if (ragdollTimeRemaining <= 0) {
            // Recover balance cleanly
            setGameState((prev) => ({ ...prev, isRagdoll: false }));
            characterGroup.rotation.z = 0;
            characterGroup.position.x = 0;
          }
        } else {
          characterGroup.rotation.z = 0;
          characterGroup.position.x = 0;

          if (!isGyroActive) {
            // --- MOUSE & WHEEL EXCLUSIVE CONTROL MODE (Gyroscope disabled) ---
            
            // Weather Grip Impact (Adhérence)
            const isRain = currentG.weather === 'rain';
            const isFog = currentG.weather === 'fog';
            const gripMult = isRain ? 0.75 : (isFog ? 0.9 : 1.0);
            const frictionDecay = isRain ? 0.15 : (isFog ? 0.25 : 0.4);
            const accMult = isRain ? 0.8 : (isFog ? 0.9 : 1.0);

            // Mouse position across screen steers direction smoothly
            if (Math.abs(mouseNormX) > 0.03) {
              const turnSpeed = mouseNormX * 3.6 * gripMult; // rad/sec steering
              rotationAngle -= turnSpeed * deltaSec;
              targetRoll = mouseNormX * -0.40; // board tilts with mouse steering
            } else if (!isLeftActive && !isRightActive) {
              targetRoll = 0;
            }

            // Mouse Left / Right Clicks steer direction and tilt the hoverboard
            if (isLeftActive && !isRightActive) {
              rotationAngle += (2.2 * gripMult) * deltaSec;
              targetRoll = -0.32;
            } else if (isRightActive && !isLeftActive) {
              rotationAngle -= (2.2 * gripMult) * deltaSec;
              targetRoll = 0.32;
            }

            // Forward pitch tilt proportional to speed
            const maxSpeedMs = effectiveMaxSpeedKmh / 3.6;
            targetPitch = (-speed / maxSpeedMs) * 0.30;

            // Speed & Throttle: Exclusively driven via Mouse Wheel / Throttle Percent
            if ((currentG.throttlePercent ?? 0) === 0 && !currentG.isCruiseControlOn && !isOverdriveEngaged) {
              speed *= (1 - frictionDecay * deltaSec);
            }
          } else {
            // --- STANDARD AUTO-GYROSCOPE MODE ---
            const isRain = currentG.weather === 'rain';
            const isFog = currentG.weather === 'fog';
            const gripMult = isRain ? 0.75 : (isFog ? 0.9 : 1.0);
            const frictionDecay = isRain ? 0.15 : (isFog ? 0.25 : 0.4);

            const maxSpeedMs = effectiveMaxSpeedKmh / 3.6;
            targetPitch = (-speed / maxSpeedMs) * 0.22; // lean forward when moving fast

            // STEERING BASED ON PRESSED MOUSE BUTTONS (Foot pressure):
            if (isLeftActive && isRightActive) {
              targetRoll = 0;
            } else if (isLeftActive && !isRightActive) {
              rotationAngle += (1.8 * gripMult) * deltaSec; // Turn Left (Left foot pressure)
              targetRoll = -0.22; // lean left
            } else if (isRightActive && !isLeftActive) {
              rotationAngle -= (1.8 * gripMult) * deltaSec; // Turn Right (Right foot pressure)
              targetRoll = 0.22; // lean right
            } else {
              targetRoll = 0;
            }

            // Friction deceleration when throttle is at 0%
            if ((currentG.throttlePercent ?? 0) === 0 && !currentG.isCruiseControlOn && !isOverdriveEngaged) {
              speed *= (1 - frictionDecay * deltaSec);
            }
          }
        }
      } else {
        // Walking mode (Dismounted) - Full WASD Foot Movement Displacement
        characterGroup.rotation.z = 0;
        characterGroup.position.x = 0;

        // Steering / Turning while walking
        if (keyLeft) {
          rotationAngle += 2.2 * deltaSec;
        }
        if (keyRight) {
          rotationAngle -= 2.2 * deltaSec;
        }

        // Walk Forward / Backward acceleration
        const maxWalkSpeedMs = 2.6; // ~9.3 km/h walk/jog
        if (keyForward) {
          speed = Math.min(speed + 3.5 * deltaSec * 4, maxWalkSpeedMs);
        } else if (keyBack) {
          speed = Math.max(speed - 3.5 * deltaSec * 4, -maxWalkSpeedMs * 0.6);
        } else {
          // Decelerate walking speed smoothly
          speed *= Math.max(0, 1 - 8.0 * deltaSec);
        }

        // Visual walking animation bobbing
        if (Math.abs(speed) > 0.1) {
          characterGroup.position.y = Math.sin(now * 0.014) * 0.07;
          characterGroup.rotation.z = Math.sin(now * 0.010) * 0.04;
        } else {
          characterGroup.position.y = 0;
          characterGroup.rotation.z = 0;
        }
      }

      // Smooth Board & Body Gyro Tilting
      boardGroup.rotation.x = THREE.MathUtils.lerp(boardGroup.rotation.x, targetPitch, deltaSec * 8);
      boardGroup.rotation.z = THREE.MathUtils.lerp(boardGroup.rotation.z, targetRoll, deltaSec * 8);
      characterGroup.rotation.x = THREE.MathUtils.lerp(characterGroup.rotation.x, targetPitch * 1.3, deltaSec * 8);

      // Safety check against NaN / physics glitches
      if (isNaN(posX) || isNaN(posZ) || isNaN(speed) || isNaN(rotationAngle)) {
        posX = currentG.playerPosition?.x ?? 0;
        posY = currentG.playerPosition?.y ?? 0.4;
        posZ = currentG.playerPosition?.z ?? 0;
        speed = 0;
        rotationAngle = 0;
      }

      // --- MOVEMENT DISPLACEMENT ---
      const dx = Math.sin(rotationAngle) * speed * deltaSec;
      const dz = Math.cos(rotationAngle) * speed * deltaSec;

      posX += dx;
      posZ += dz;

      // --- PHYSICAL COLLISIONS (HOUSES/BUILDINGS, HIGHWAY GUARDRAILS & TREES) ---
      const PLAYER_COLLISION_RADIUS = 0.8;
      let collidedWithObstacle = false;
      let maxObstacleImpactSpeedKmh = 0;

      // 0. PERIMETER HIGHWAY REALISTIC PHYSICAL COLLISIONS (Guardrails, Central Median & Ramp Connectors)
      const absX = Math.abs(posX);
      const absZ = Math.abs(posZ);
      const isOnOrNearHighway = absX > 610 || absZ > 610;

      if (isOnOrNearHighway && currentG.isMounted && !currentG.isRagdoll) {
        const RAMP_GAP_DIST = 22.0; // 44m opening gap at off-ramps (-22m to +22m) -> 100% open for smooth exit/entry!
        const currentSpeedKmh = Math.abs(speed) * 3.6;

        // A) NORTH LEG (posZ near +640m)
        if (posZ >= 612 && posZ <= 660 && absX <= 560) {
          // Outer Guardrail (Z = +652.5m)
          if (posZ > 652.5) {
            posZ = 652.5;
            speed *= 0.985;
          }
          // Inner Guardrail (Z = +627.5m) - ONLY outside ramp opening
          else if (posZ < 627.5 && absX > RAMP_GAP_DIST) {
            posZ = 627.5;
            speed *= 0.985;
          }
          // Central Concrete Median Barrier (Z = +640.0m) - ONLY outside ramp opening
          else if (Math.abs(posZ - 640.0) < 0.6 && absX > RAMP_GAP_DIST) {
            posZ = posZ < 640.0 ? 639.2 : 640.8;
            speed *= 0.985;
          }
        }
        // B) SOUTH LEG (posZ near -640m)
        else if (posZ <= -612 && posZ >= -660 && absX <= 560) {
          if (posZ < -652.5) {
            posZ = -652.5;
            speed *= 0.985;
          }
          else if (posZ > -627.5 && absX > RAMP_GAP_DIST) {
            posZ = -627.5;
            speed *= 0.985;
          }
          else if (Math.abs(posZ - -640.0) < 0.6 && absX > RAMP_GAP_DIST) {
            posZ = posZ < -640.0 ? -639.2 : -640.8;
            speed *= 0.985;
          }
        }
        // C) EAST LEG (posX near +640m)
        else if (posX >= 612 && posX <= 660 && absZ <= 560) {
          if (posX > 652.5) {
            posX = 652.5;
            speed *= 0.985;
          }
          else if (posX < 627.5 && absZ > RAMP_GAP_DIST) {
            posX = 627.5;
            speed *= 0.985;
          }
          else if (Math.abs(posX - 640.0) < 0.6 && absZ > RAMP_GAP_DIST) {
            posX = posX < 640.0 ? 639.2 : 640.8;
            speed *= 0.985;
          }
        }
        // D) WEST LEG (posX near -640m)
        else if (posX <= -612 && posX >= -660 && absZ <= 560) {
          if (posX < -652.5) {
            posX = -652.5;
            speed *= 0.985;
          }
          else if (posX > -627.5 && absZ > RAMP_GAP_DIST) {
            posX = -627.5;
            speed *= 0.985;
          }
          else if (Math.abs(posX - -640.0) < 0.6 && absZ > RAMP_GAP_DIST) {
            posX = posX < -640.0 ? -639.2 : -640.8;
            speed *= 0.985;
          }
        }
        // E) CORNER CURVES (absX > 560 AND absZ > 560)
        else if (absX > 560 && absZ > 560) {
          const cx = posX > 0 ? 560 : -560;
          const cz = posZ > 0 ? 560 : -560;
          const dist = Math.hypot(posX - cx, posZ - cz);
          const ang = Math.atan2(posZ - cz, posX - cx);

          // Outer Curve Rail (Radius = 93.2m)
          if (dist > 93.2) {
            posX = cx + Math.cos(ang) * 93.2;
            posZ = cz + Math.sin(ang) * 93.2;
            speed *= 0.985;
          }
          // Inner Curve Rail (Radius = 66.8m)
          else if (dist < 66.8) {
            posX = cx + Math.cos(ang) * 66.8;
            posZ = cz + Math.sin(ang) * 66.8;
            speed *= 0.985;
          }
        }
        // F) RAMP CONNECTOR SIDE BARRIERS (When navigating ramp connectors between 540m and 626m)
        if (posZ >= 540 && posZ <= 626 && Math.abs(posX) <= 15) {
          if (posX < -11.5) { posX = -11.5; speed *= 0.985; }
          else if (posX > 11.5) { posX = 11.5; speed *= 0.985; }
        } else if (posZ <= -540 && posZ >= -626 && Math.abs(posX) <= 15) {
          if (posX < -11.5) { posX = -11.5; speed *= 0.985; }
          else if (posX > 11.5) { posX = 11.5; speed *= 0.985; }
        } else if (posX >= 540 && posX <= 626 && Math.abs(posZ) <= 15) {
          if (posZ < -11.5) { posZ = -11.5; speed *= 0.985; }
          else if (posZ > 11.5) { posZ = 11.5; speed *= 0.985; }
        } else if (posX <= -540 && posX >= -626 && Math.abs(posZ) <= 15) {
          if (posZ < -11.5) { posZ = -11.5; speed *= 0.985; }
          else if (posZ > 11.5) { posZ = 11.5; speed *= 0.985; }
        }
      }

      // 1. Check Building Box Collisions (Houses) - Optimized with Spatial Filter
      for (let i = 0; i < buildingColliders.length; i++) {
        const b = buildingColliders[i];
        if (Math.abs(b.bx - posX) > 35 || Math.abs(b.bz - posZ) > 35) continue;

        const minX = b.minX - PLAYER_COLLISION_RADIUS;
        const maxX = b.maxX + PLAYER_COLLISION_RADIUS;
        const minZ = b.minZ - PLAYER_COLLISION_RADIUS;
        const maxZ = b.maxZ + PLAYER_COLLISION_RADIUS;

        if (posX > minX && posX < maxX && posZ > minZ && posZ < maxZ) {
          collidedWithObstacle = true;
          const currentSpeedKmh = Math.abs(speed) * 3.6;
          if (currentSpeedKmh > maxObstacleImpactSpeedKmh) {
            maxObstacleImpactSpeedKmh = currentSpeedKmh;
          }

          // Solid wall physics: Push player out to nearest building face
          const dLeft = posX - minX;
          const dRight = maxX - posX;
          const dTop = posZ - minZ;
          const dBottom = maxZ - posZ;

          const minOverlap = Math.min(dLeft, dRight, dTop, dBottom);

          if (minOverlap === dLeft) {
            posX = minX;
          } else if (minOverlap === dRight) {
            posX = maxX;
          } else if (minOverlap === dTop) {
            posZ = minZ;
          } else {
            posZ = maxZ;
          }
        }
      }

      // 2. Check Tree Trunk Collisions - Optimized with Spatial Filter
      for (let i = 0; i < treeColliders.length; i++) {
        const tree = treeColliders[i];
        if (Math.abs(tree.x - posX) > 20 || Math.abs(tree.z - posZ) > 20) continue;

        const dist = Math.hypot(posX - tree.x, posZ - tree.z);
        const minDist = tree.radius + PLAYER_COLLISION_RADIUS;

        if (dist < minDist && dist > 0.001) {
          collidedWithObstacle = true;
          const currentSpeedKmh = Math.abs(speed) * 3.6;
          if (currentSpeedKmh > maxObstacleImpactSpeedKmh) {
            maxObstacleImpactSpeedKmh = currentSpeedKmh;
          }

          // Push player outside tree radius
          const nx = (posX - tree.x) / dist;
          const nz = (posZ - tree.z) / dist;

          posX = tree.x + nx * minDist;
          posZ = tree.z + nz * minDist;
        }
      }

      // 3. Check Streetlight Pole Collisions - Optimized with Spatial Filter
      const streetlightColliders = lightingManager.getColliders();
      for (let i = 0; i < streetlightColliders.length; i++) {
        const pole = streetlightColliders[i];
        if (Math.abs(pole.x - posX) > 20 || Math.abs(pole.z - posZ) > 20) continue;

        const dist = Math.hypot(posX - pole.x, posZ - pole.z);
        const minDist = pole.radius + PLAYER_COLLISION_RADIUS;

        if (dist < minDist && dist > 0.001) {
          collidedWithObstacle = true;
          const currentSpeedKmh = Math.abs(speed) * 3.6;
          if (currentSpeedKmh > maxObstacleImpactSpeedKmh) {
            maxObstacleImpactSpeedKmh = currentSpeedKmh;
          }

          // Push player outside streetlight pole radius
          const nx = (posX - pole.x) / dist;
          const nz = (posZ - pole.z) / dist;

          posX = pole.x + nx * minDist;
          posZ = pole.z + nz * minDist;
        }
      }

      // 3. Collision Impact Response (> 15 km/h vs <= 15 km/h)
      if (collidedWithObstacle) {
        if (maxObstacleImpactSpeedKmh > 15.0) {
          // SPEED > 15 KM/H: Bounce off wall/tree + crash audio + structural damage & ragdoll (dampened by equipped protections)
          const isShieldOn = equippedAccs.includes(6);
          speed = -speed * (isShieldOn ? 0.15 : 0.35); // Gentle recoil if Quantum Shield is active

          const now = performance.now();
          if (now - lastObstacleImpactTime > 400) {
            lastObstacleImpactTime = now;
            if (isShieldOn) {
              audioEngine.playChime(); // Soft energy shield deflection
            } else {
              audioEngine.playBuzzer();
            }
          }

          if (currentG.isMounted) {
            setGameState((prev) => {
              const accs = prev.equippedAccessoryIds || [];
              const isShieldActive = accs.includes(6);
              const isApexHelmet = accs.includes(5);
              const isReinforced = prev.upgrades?.reinforcedChassis;

              // Structural damage calculation with protection stacking
              const equippedId = prev.equippedHoverboardId ?? 0;
              const bDef = HOVERBOARD_MODELS[equippedId] || HOVERBOARD_MODELS[0];
              const isIndestructible = bDef.isIndestructible || equippedId === 12 || equippedId === 13;

              const baseDamage = Math.min(50, Math.max(6, (maxObstacleImpactSpeedKmh - 12.0) * 1.6));
              let damageMult = 1.0;
              if (isReinforced) damageMult *= 0.5; // -50% from Titanium Chassis
              if (isApexHelmet) damageMult *= 0.7; // -30% from Apex Helmet 8K
              if (isShieldActive) damageMult *= 0.12; // -88% absorbed by Quantum Shield!

              const damageAmount = isIndestructible ? 0 : baseDamage * damageMult;

              const currentParts = isIndestructible
                ? { thruster: 100, levitation: 100, coupling: 100 }
                : (prev.hoverboardConditions?.[equippedId] ?? prev.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 });
              const newThruster = isIndestructible ? 100 : Math.max(0, currentParts.thruster - damageAmount);
              const newLev = isIndestructible ? 100 : Math.max(0, currentParts.levitation - damageAmount);
              const newCoup = isIndestructible ? 100 : Math.max(0, currentParts.coupling - damageAmount);
              const newParts = { thruster: newThruster, levitation: newLev, coupling: newCoup };
              const newHealth = isIndestructible ? 100 : Math.round((newThruster + newLev + newCoup) / 3);

              const updatedConditions = { ...(prev.hoverboardConditions || {}), [equippedId]: newParts };
              const updatedHealths = { ...(prev.hoverboardHealths || {}), [equippedId]: newHealth };

              const newLossCount = isShieldActive || isIndestructible ? (prev.balanceLossCount ?? 0) : (prev.balanceLossCount ?? 0) + 1;
              const maxFalls = prev.upgrades?.gyroAntiFall ? 25 : 15;
              const shouldDismount = !isIndestructible && (newLossCount >= maxFalls);

              // Ragdoll Immunity: Quantum Shield = 100% immune to ragdoll!
              // Stabilizers (Accessory 3 or gyroAntiFall upgrade) increase min ragdoll speed threshold from 18 to 35 km/h!
              const minRagdollSpeed = (accs.includes(3) || prev.upgrades?.gyroAntiFall) ? 35.0 : 18.0;
              const triggerRagdoll = !isIndestructible && !isShieldActive && maxObstacleImpactSpeedKmh > minRagdollSpeed && !shouldDismount;

              return {
                ...prev,
                isRagdoll: triggerRagdoll ? true : (isIndestructible ? false : prev.isRagdoll),
                isMounted: shouldDismount ? false : prev.isMounted,
                balanceLossCount: shouldDismount ? 0 : newLossCount,
                boardHealth: newHealth,
                partsCondition: newParts,
                hoverboardConditions: updatedConditions,
                hoverboardHealths: updatedHealths,
              };
            });

            // Helmet Protection reduces ragdoll fall recovery time
            if (!isShieldOn) {
              const minRagdollSpeed = (equippedAccs.includes(3) || currentG.upgrades?.gyroAntiFall) ? 35.0 : 18.0;
              if (maxObstacleImpactSpeedKmh > minRagdollSpeed) {
                let duration = 2.5;
                if (equippedAccs.includes(0)) duration *= 0.5; // Cyberpunk Helmet reduces fall recovery to 1.25s
                if (equippedAccs.includes(5)) duration *= 0.3; // Apex 8K Helmet reduces fall recovery to 0.75s
                ragdollTimeRemaining = duration;
              }
            }
          }
        } else {
          // SPEED <= 15 KM/H: Solid barrier stop smoothly without damage or ragdoll
          speed *= 0.1;
        }
      }

      const speedKmh = Math.abs(speed) * 3.6;

      // Keep inside city & perimeter highway boundaries (R = 640m -> bounds = ±720m)
      const minBound = -720;
      const maxBound = 720;
      const hitBoundary = (posX <= minBound + 1 || posX >= maxBound - 1 || posZ <= minBound + 1 || posZ >= maxBound - 1);
      
      posX = Math.max(Math.min(posX, maxBound), minBound);
      posZ = Math.max(Math.min(posZ, maxBound), minBound);

      const lastBoundaryHit = currentG.lastBoundaryHitTimestamp ?? 0;
      const canHitBoundaryFall = performance.now() - lastBoundaryHit > 5000;
      const equippedId = currentG.equippedHoverboardId ?? 0;
      const currentBoardDef = HOVERBOARD_MODELS[equippedId] || HOVERBOARD_MODELS[0];
      const isIndestructibleBoard = currentBoardDef.isIndestructible || equippedId === 12 || equippedId === 13;

      if (hitBoundary && speedKmh > 8.0 && !currentG.isRagdoll && currentG.isMounted && canHitBoundaryFall && !isIndestructibleBoard) {
        setGameState((prev) => {
          const equippedId = prev.equippedHoverboardId ?? 0;
          const bDef = HOVERBOARD_MODELS[equippedId] || HOVERBOARD_MODELS[0];
          const isIndestructible = bDef.isIndestructible || equippedId === 12 || equippedId === 13;
          const isReinforced = prev.upgrades?.reinforcedChassis;
          const damageAmount = isIndestructible ? 0 : (isReinforced ? 2.5 : 5.0);

          const currentParts = isIndestructible
            ? { thruster: 100, levitation: 100, coupling: 100 }
            : (prev.hoverboardConditions?.[equippedId] ?? prev.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 });
          const newThruster = isIndestructible ? 100 : Math.max(0, currentParts.thruster - damageAmount);
          const newLev = isIndestructible ? 100 : Math.max(0, currentParts.levitation - damageAmount);
          const newCoup = isIndestructible ? 100 : Math.max(0, currentParts.coupling - damageAmount);
          const newParts = { thruster: newThruster, levitation: newLev, coupling: newCoup };
          const newHealth = isIndestructible ? 100 : Math.round((newThruster + newLev + newCoup) / 3);

          const updatedConditions = { ...(prev.hoverboardConditions || {}), [equippedId]: newParts };
          const updatedHealths = { ...(prev.hoverboardHealths || {}), [equippedId]: newHealth };

          const newLossCount = (prev.balanceLossCount ?? 0) + 1;
          const maxFalls = prev.upgrades?.gyroAntiFall ? 25 : 15;
          const shouldDismount = newLossCount >= maxFalls;

          audioEngine.playBuzzer();

          return {
            ...prev,
            isRagdoll: true,
            isMounted: shouldDismount ? false : prev.isMounted,
            balanceLossCount: shouldDismount ? 0 : newLossCount,
            partsCondition: newParts,
            boardHealth: newHealth,
            hoverboardConditions: updatedConditions,
            hoverboardHealths: updatedHealths,
            lastBoundaryHitTimestamp: performance.now(),
            physicsDebug: {
              ...(prev.physicsDebug ?? {
                collisionBoundaryAlert: false,
                distanceToBoundary: 200,
                impactForceG: 1.0,
                fallStatus: 'STABLE',
                autoFallOnCollision: false,
                nearObstacle: false,
              }),
              fallStatus: 'BOUNDARY_HIT',
            },
          };
        });
      }

      // Jump & Hover height calculation based on equipped board
      const baseHeightCm = equippedBoard.floatingHeightCm ?? 10;
      const partsForHover = currentG.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 };
      const levRatioForHover = partsForHover.levitation / 100;
      const baseHoverHeight = (baseHeightCm / 100) * levRatioForHover;

      if (triggerJump && jumpOffset <= 0.02) {
        triggerJump = false;
        const jumpMultiplier = equippedBoard.jumpHeightMultiplier || 1.5;
        jumpVel = 6.0 * jumpMultiplier;
        audioEngine.playChime();
      }
      if (jumpOffset > 0 || jumpVel !== 0) {
        jumpVel -= 18.0 * deltaSec;
        jumpOffset += jumpVel * deltaSec;
        if (jumpOffset < 0) {
          jumpOffset = 0;
          jumpVel = 0;
        }
      }

      playerGroup.position.set(posX, posY + jumpOffset, posZ);
      playerGroup.rotation.y = rotationAngle;

       // Hoverboard Levitation / Ground Resting Position & Physics Dynamics
      if (currentG.isMounted && !currentG.isRagdoll) {
        const levWobble = (1.0 - levRatioForHover) * Math.sin(now * 0.02) * 0.04;
        const hoverFloat = Math.sin(now * 0.004) * 0.04 + Math.sin(now * 0.012) * 0.015;

        const boardY = baseHoverHeight + hoverFloat + levWobble;
        boardGroup.position.set(0, boardY, 0);
        
        // Character Group stays perfectly attached on top of the hoverboard deck
        characterGroup.position.y = boardY;
        
        // Smooth physical board pitch & roll banking
        boardGroup.rotation.x = THREE.MathUtils.lerp(boardGroup.rotation.x, targetPitch, deltaSec * 10);
        boardGroup.rotation.z = THREE.MathUtils.lerp(boardGroup.rotation.z, targetRoll, deltaSec * 10);

        // Realistic Rider Dynamic Body Stance (leans into turns & crouches slightly for high-speed aerodynamics)
        const speedRatio = Math.min(1.0, Math.abs(speed) / (effectiveMaxSpeedKmh / 3.6));
        torsoGroup.position.y = THREE.MathUtils.lerp(torsoGroup.position.y, 1.25 - speedRatio * 0.15, deltaSec * 8);
        torsoGroup.rotation.x = THREE.MathUtils.lerp(torsoGroup.rotation.x, speedRatio * 0.18, deltaSec * 8);
        characterGroup.rotation.z = THREE.MathUtils.lerp(characterGroup.rotation.z, boardGroup.rotation.z * 0.90, deltaSec * 10);

        // Keep Arms and Head groups perfectly aligned at the shoulder and neck levels of the crouching torso
        leftArmGroup.position.y = torsoGroup.position.y;
        rightArmGroup.position.y = torsoGroup.position.y;
        headGroup.position.y = torsoGroup.position.y + 0.53;

        // Dynamic Arm Balancing & Wind Resistance Flutter
        const bank = boardGroup.rotation.z;
        const windSway = Math.sin(now * 0.015) * 0.03 * speedRatio;
        leftArmGroup.rotation.x = speedRatio * 0.35 + windSway;
        rightArmGroup.rotation.x = speedRatio * 0.35 - windSway;
        leftArmGroup.rotation.z = Math.PI / 8 - bank * 0.45;
        rightArmGroup.rotation.z = -Math.PI / 8 - bank * 0.45;

        // Procedural Leg Joint Bending (Anatomically perfect leg crouch and banking lean)
        const hipsY = torsoGroup.position.y - 0.45;
        const leftLegLength = hipsY - 0.08 - bank * 0.12;
        const rightLegLength = hipsY - 0.08 + bank * 0.12;

        leftLeg.scale.y = Math.max(0.3, leftLegLength / 0.8);
        rightLeg.scale.y = Math.max(0.3, rightLegLength / 0.8);

        leftLeg.position.y = 0.08 + leftLegLength / 2;
        rightLeg.position.y = 0.08 + rightLegLength / 2;

        const crouchAmount = 1.25 - torsoGroup.position.y;
        leftLeg.rotation.z = 0.1 + crouchAmount * 1.8 - bank * 0.15;
        rightLeg.rotation.z = -0.1 - crouchAmount * 1.8 - bank * 0.15;
        leftLeg.rotation.x = -crouchAmount * 0.8;
        rightLeg.rotation.x = -crouchAmount * 0.8;

        // Sync cargo pockets to stay attached to thighs
        leftPocket.position.y = leftLeg.position.y;
        rightPocket.position.y = rightLeg.position.y;
        leftPocket.rotation.x = leftLeg.rotation.x;
        leftPocket.rotation.z = leftLeg.rotation.z;
        rightPocket.rotation.x = rightLeg.rotation.x;
        rightPocket.rotation.z = rightLeg.rotation.z;

        // Sneakers perfectly flat on top of the banking deck
        leftSneaker.rotation.x = boardGroup.rotation.x;
        leftSneaker.rotation.z = boardGroup.rotation.z;
        rightSneaker.rotation.x = boardGroup.rotation.x;
        rightSneaker.rotation.z = boardGroup.rotation.z;
      } else {
        // Dismounted: Board rests flat on the ground beside the player
        boardGroup.position.set(1.1, 0.05, -0.2);
        boardGroup.rotation.set(0, 0, 0);
        
        // Reset torso, head, and shoulder levels
        torsoGroup.position.y = 1.25;
        torsoGroup.rotation.x = 0;
        leftArmGroup.position.y = 1.25;
        rightArmGroup.position.y = 1.25;
        headGroup.position.y = 1.78;

        leftArmGroup.rotation.set(0, 0, 0);
        rightArmGroup.rotation.set(0, 0, 0);

        characterGroup.rotation.z = 0;

        // Reset legs and feet to neutral standing position
        leftLeg.scale.set(1, 1, 1);
        rightLeg.scale.set(1, 1, 1);
        leftLeg.position.set(-0.20, 0.52, -0.42);
        rightLeg.position.set(0.20, 0.52, 0.42);
        leftLeg.rotation.set(0, 0, 0.1);
        rightLeg.rotation.set(0, 0, -0.1);

        leftPocket.position.set(-0.32, 0.52, -0.42);
        rightPocket.position.set(0.32, 0.52, 0.42);
        leftPocket.rotation.set(0, 0, 0);
        rightPocket.rotation.set(0, 0, 0);

        leftSneaker.rotation.set(0, Math.PI / 12, 0);
        rightSneaker.rotation.set(0, -Math.PI / 12, 0);
      }

      // --- CAMERA FOLLOW ---
      if (currentG.isCinematicView) {
        const cinematicAngle = now * 0.0003;
        const cinematicRadius = 14 + Math.sin(now * 0.0002) * 5;
        const cinematicHeight = posY + 3.5 + Math.sin(now * 0.0004) * 2.5;
        _scratchCamCinematic.set(
          posX + Math.cos(cinematicAngle) * cinematicRadius,
          cinematicHeight,
          posZ + Math.sin(cinematicAngle) * cinematicRadius
        );
        camera.position.lerp(_scratchCamCinematic, 0.08);
        camera.lookAt(posX, posY + 1.2, posZ);
      } else {
        const isOrbitingNow = (keyCtrl && rightButtonDown) || (leftButtonDown && middleButtonDown);

        // When not holding orbit keys, smoothly decay orbit offsets back to standard camera view
        if (!isOrbitingNow) {
          cameraOrbitYaw *= 0.88;
          cameraOrbitPitch *= 0.88;
          if (Math.abs(cameraOrbitYaw) < 0.001) cameraOrbitYaw = 0;
          if (Math.abs(cameraOrbitPitch) < 0.001) cameraOrbitPitch = 0;
          if (cameraOrbitYaw === 0 && cameraOrbitPitch === 0) {
            isOrbitingCameraActive = false;
          }
        }

        const totalCamAngle = rotationAngle + cameraOrbitYaw;
        const totalCamHeight = posY + 4 + cameraOrbitPitch;
        const camDistance = cameraZoomDistance;

        _scratchCamOffset.set(
          posX - Math.sin(totalCamAngle) * camDistance,
          totalCamHeight,
          posZ - Math.cos(totalCamAngle) * camDistance
        );

        if (isJustTeleported) {
          camera.position.copy(_scratchCamOffset);
        } else {
          const lerpRate = isOrbitingNow ? 0.35 : 0.12;
          camera.position.lerp(_scratchCamOffset, lerpRate);
        }
        camera.lookAt(posX, posY + 1.2, posZ);
      }

      // --- DYNAMIC LIGHT TRAIL & DUAL NEON THRUSTER RIBBON SYSTEM ---
      // Determine dynamic trail color based on Driving Mode & Speed Ratio
      const currentSpeedKmh = Math.abs(currentG.playerSpeedKmh || (speed * 3.6) || 0);
      const activeDriveMode = currentG.drivingMode || 'standard';
      const speedRatio = Math.min(1.0, currentSpeedKmh / Math.max(1, effectiveMaxSpeedWithBoost));

      // 1. Base color per driving mode (Low Speed vs High Speed)
      let modeR = 0.02, modeG = 0.75, modeB = 0.98; // Standard: Electric Cyan
      let hiSpeedR = 0.85, hiSpeedG = 0.95, hiSpeedB = 1.00; // Standard High Speed: Plasma Ice-White

      if (activeDriveMode === 'eco') {
        modeR = 0.05; modeG = 0.85; modeB = 0.40; // Eco: Emerald Green
        hiSpeedR = 0.85; hiSpeedG = 0.95; hiSpeedB = 0.15; // Eco High Speed: Electric Gold-Green
      } else if (activeDriveMode === 'sport') {
        modeR = 0.95; modeG = 0.10; modeB = 0.85; // Sport: Neon Magenta/Fuchsia
        hiSpeedR = 1.00; hiSpeedG = 0.35; hiSpeedB = 0.05; // Sport High Speed: Fiery Hyper-Orange
      }

      // 2. Interpolate base trail color based on current speed
      let trailR = modeR + (hiSpeedR - modeR) * (speedRatio * 0.85);
      let trailG = modeG + (hiSpeedG - modeG) * (speedRatio * 0.85);
      let trailB = modeB + (hiSpeedB - modeB) * (speedRatio * 0.85);

      // 3. Apply Overdrive or Custom Thruster Glow overrides
      if (isOverdriveEngaged) {
        trailR = 1.00;
        trailG = 0.20 + Math.sin(now * 0.02) * 0.15;
        trailB = 0.85 + Math.cos(now * 0.02) * 0.15;
      } else if (customGlow === 'hyper_plasma') {
        trailR = trailR * 0.25 + 0.98 * 0.75;
        trailG = trailG * 0.25 + 0.10 * 0.75;
        trailB = trailB * 0.25 + 0.85 * 0.75;
      } else if (customGlow === 'overdrive_vortex') {
        trailR = trailR * 0.25 + 0.65 * 0.75;
        trailG = trailG * 0.25 + 0.10 * 0.75;
        trailB = trailB * 0.25 + 1.00 * 0.75;
      } else if (customGlow === 'antimatter_gold') {
        trailR = trailR * 0.25 + 1.00 * 0.75;
        trailG = trailG * 0.25 + 0.82 * 0.75;
        trailB = trailB * 0.25 + 0.15 * 0.75;
      } else if (customGlow === 'cosmic_tachyon') {
        trailR = trailR * 0.25 + 0.05 * 0.75;
        trailG = trailG * 0.25 + 0.98 * 0.75;
        trailB = trailB * 0.25 + 0.80 * 0.75;
      }

      const isRiding = isPowered && currentG.isMounted;
      const isMovingTrail = isRiding && (Math.abs(speed) > 0.3 || isOverdriveEngaged);

      // Record thruster world positions for ribbon geometry history
      if (isRiding) {
        const emitZ = -1.1;
        const cosR = Math.cos(rotationAngle);
        const sinR = Math.sin(rotationAngle);

        // Left Thruster World Position
        const leftOffX = -0.35;
        const lWorldX = posX + sinR * emitZ + cosR * leftOffX;
        const lWorldY = posY + 0.18;
        const lWorldZ = posZ + cosR * emitZ - sinR * leftOffX;

        // Right Thruster World Position
        const rightOffX = 0.35;
        const rWorldX = posX + sinR * emitZ + cosR * rightOffX;
        const rWorldY = posY + 0.18;
        const rWorldZ = posZ + cosR * emitZ - sinR * rightOffX;

        ribbonHistory.unshift({
          leftX: lWorldX, leftY: lWorldY, leftZ: lWorldZ,
          rightX: rWorldX, rightY: rWorldY, rightZ: rWorldZ,
        });

        if (ribbonHistory.length > RIBBON_SEGMENTS) {
          ribbonHistory.pop();
        }
      } else {
        ribbonHistory.length = 0;
      }

      // Update Ribbon Mesh Geometry, Dynamic Width & Color Gradient
      const rPos = ribbonGeo.attributes.position.array as Float32Array;
      const rCol = ribbonGeo.attributes.color.array as Float32Array;

      // Dynamic ribbon width based on speed & overdrive
      const baseRibbonWidth = 0.05 + 0.08 * speedRatio + (isOverdriveEngaged ? 0.07 : 0);

      for (let s = 0; s < RIBBON_SEGMENTS; s++) {
        const seg = ribbonHistory[s];
        const baseIdx = s * 4 * 3;

        if (seg && isRiding && ribbonHistory.length > 1) {
          const sRatio = s / RIBBON_SEGMENTS;
          const fade = Math.pow(Math.max(0, 1 - sRatio), 1.4);

          // Hot white-hot core at thruster nozzle root (s = 0) shifting to mode color at tail
          const coreGlow = Math.max(0, (1 - sRatio * 2.5) * (0.35 + speedRatio * 0.55));
          const segR = Math.min(1.0, trailR + coreGlow);
          const segG = Math.min(1.0, trailG + coreGlow);
          const segB = Math.min(1.0, trailB + coreGlow);

          const curWidth = baseRibbonWidth * (1.0 - sRatio * 0.35);

          // Left ribbon (vertex 0 and vertex 1 for width)
          rPos[baseIdx]     = seg.leftX;
          rPos[baseIdx + 1] = seg.leftY - curWidth;
          rPos[baseIdx + 2] = seg.leftZ;

          rPos[baseIdx + 3] = seg.leftX;
          rPos[baseIdx + 4] = seg.leftY + curWidth;
          rPos[baseIdx + 5] = seg.leftZ;

          // Right ribbon (vertex 2 and vertex 3 for width)
          rPos[baseIdx + 6] = seg.rightX;
          rPos[baseIdx + 7] = seg.rightY - curWidth;
          rPos[baseIdx + 8] = seg.rightZ;

          rPos[baseIdx + 9]  = seg.rightX;
          rPos[baseIdx + 10] = seg.rightY + curWidth;
          rPos[baseIdx + 11] = seg.rightZ;

          // Colors
          for (let v = 0; v < 4; v++) {
            rCol[baseIdx + v * 3]     = segR * fade;
            rCol[baseIdx + v * 3 + 1] = segG * fade;
            rCol[baseIdx + v * 3 + 2] = segB * fade;
          }
        } else {
          for (let k = 0; k < 12; k++) {
            rPos[baseIdx + k] = -1000;
            rCol[baseIdx + k] = 0;
          }
        }
      }
      ribbonGeo.attributes.position.needsUpdate = true;
      ribbonGeo.attributes.color.needsUpdate = true;

      // Update & emit high-speed particle trail
      if (isMovingTrail) {
        // Emit 4-6 particles per frame based on speed
        const particlesToEmit = Math.min(8, Math.floor(4 + speedRatio * 4));
        for (let pCount = 0; pCount < particlesToEmit; pCount++) {
          const p = trailParticles[nextParticleIndex];
          nextParticleIndex = (nextParticleIndex + 1) % TRAIL_PARTICLE_COUNT;

          const sideOffset = (pCount % 2 === 0) ? -0.35 : 0.35;
          const emitOffsetZ = -1.1;

          const cosR = Math.cos(rotationAngle);
          const sinR = Math.sin(rotationAngle);

          p.x = posX + sinR * emitOffsetZ + cosR * sideOffset + (Math.random() - 0.5) * 0.20;
          p.y = posY + 0.18 + (Math.random() - 0.5) * 0.20;
          p.z = posZ + cosR * emitOffsetZ - sinR * sideOffset + (Math.random() - 0.5) * 0.20;

          const pVelMult = 0.25 + speedRatio * 0.20;
          p.vx = -sinR * (speed * pVelMult) + (Math.random() - 0.5) * (0.4 + speedRatio * 0.4);
          p.vy = (Math.random() - 0.1) * (0.5 + speedRatio * 0.3);
          p.vz = -cosR * (speed * pVelMult) + (Math.random() - 0.5) * (0.4 + speedRatio * 0.4);

          p.life = 0;
          p.maxLife = 0.30 + Math.random() * (0.35 + speedRatio * 0.25);

          p.r = trailR;
          p.g = trailG;
          p.b = trailB;
        }
      }

      // Update particle trail position buffer
      const trailPosArr = trailGeo.attributes.position.array as Float32Array;
      const trailColArr = trailGeo.attributes.color.array as Float32Array;

      for (let i = 0; i < TRAIL_PARTICLE_COUNT; i++) {
        const p = trailParticles[i];
        if (p.life < p.maxLife) {
          p.life += deltaSec;
          p.x += p.vx * deltaSec;
          p.y += p.vy * deltaSec;
          p.z += p.vz * deltaSec;

          const fade = Math.max(0, 1 - p.life / p.maxLife);
          trailPosArr[i * 3] = p.x;
          trailPosArr[i * 3 + 1] = p.y;
          trailPosArr[i * 3 + 2] = p.z;

          trailColArr[i * 3] = p.r * fade;
          trailColArr[i * 3 + 1] = p.g * fade;
          trailColArr[i * 3 + 2] = p.b * fade;
        } else {
          trailPosArr[i * 3 + 1] = -1000;
        }
      }
      trailGeo.attributes.position.needsUpdate = true;
      trailGeo.attributes.color.needsUpdate = true;

      // --- CHARGING AT STATIONS (REQUIRES HOVERBOARD POWERED OFF!) ---
      let isNearServiceStationZone = false;
      let activeStationId: string | undefined = undefined;

      // Low battery warning beep audio feedback (< 20%)
      if (!isPausedRef.current && currentG.isMounted && !currentG.isCharging) {
        const batteryRatio = Math.min(Math.max(currentG.currentBatteryKm / effectiveAutonomyKm, 0), 1);
        audioEngine.playBatteryWarningBeep(batteryRatio);
      }

      for (let i = 0; i < chargingStations.length; i++) {
        const cPos = chargingStations[i];
        const dx = posX - cPos.x;
        const dz = posZ - cPos.z;
        if (dx * dx + dz * dz < 36.0) { // 6.0m squared
          isNearServiceStationZone = true;
          activeStationId = `STATION-NEO-${String(i + 1).padStart(2, '0')}`;
          break;
        }
      }

      if (currentG.isNearServiceStation !== isNearServiceStationZone || currentG.currentStationId !== activeStationId) {
        setGameState((prev) => ({
          ...prev,
          isNearServiceStation: isNearServiceStationZone,
          currentStationId: activeStationId
        }));
      }

      // --- ANIMATE CHARGING STATION HOLOGRAMS & SKY BEACONS ---
      animatedStationElements.forEach((el, index) => {
        el.holoMesh.rotation.y += 1.8 * deltaSec;
        el.holoMesh.rotation.x += 0.8 * deltaSec;

        if (el.portalRing) {
          el.portalRing.rotation.z += 1.8 * deltaSec;
          el.portalRing.rotation.y += 0.9 * deltaSec;
        }

        const pulseOpacity = 0.2 + Math.sin(now * 0.004 + index) * 0.12;
        (el.beamMesh.material as THREE.MeshBasicMaterial).opacity = pulseOpacity;

        if (currentG.isCharging) {
          el.light.intensity = 12 + Math.sin(now * 0.02) * 6;
        } else {
          el.light.intensity = 8;
        }
      });

      // --- COLLECTIBLE ORBS RESPAWN QUEUE (5 SEC DELAY -> 2 NEW ORBS SPAWN, UP TO 20 TOTAL ON ROAD) ---
      for (let i = pendingOrbRespawns.length - 1; i >= 0; i--) {
        pendingOrbRespawns[i].timeLeft -= deltaSec;
        if (pendingOrbRespawns[i].timeLeft <= 0) {
          const spawnCount = pendingOrbRespawns[i].count;
          pendingOrbRespawns.splice(i, 1);

          let spawned = 0;
          for (const orb of batteryCollectibles) {
            if (spawned >= spawnCount) break;
            if (orb.collected) {
              const newPos = getRandomRoadPosition();
              // Prevent spawning directly on top of the player
              const dx = posX - newPos.x;
              const dz = posZ - newPos.z;
              if (dx * dx + dz * dz > 225) { // 15m squared
                orb.pos.copy(newPos);
                orb.mesh.position.copy(newPos);
                orb.mesh.position.y = orb.baseY;
                orb.mesh.visible = true;
                orb.collected = false;
                spawned++;
              }
            }
          }
        }
      }

      // --- COLLECTIBLES CHECK & ANIMATION ---
      batteryCollectibles.forEach((bat, idx) => {
        if (!bat.collected) {
          bat.mesh.position.y = bat.baseY + Math.sin(now * 0.003 + idx * 1.3) * 0.25;
          bat.mesh.rotation.y += bat.rotSpeed * deltaSec;
          bat.mesh.rotation.x += (bat.rotSpeed * 0.4) * deltaSec;

          const dx = posX - bat.pos.x;
          const dz = posZ - bat.pos.z;
          if (dx * dx + dz * dz < 5.29) { // 2.3m squared
            bat.collected = true;
            bat.mesh.visible = false;
            audioEngine.playCollectibleSound();

            setGameState((prev) => ({
              ...prev,
              money: prev.money + 50,
              collectiblesFound: prev.collectiblesFound + 1,
            }));

            // When an orb is collected, 5 seconds later 2 new orbs appear on the road (total capped at 20 on road)
            pendingOrbRespawns.push({ timeLeft: 5.0, count: 2 });
          }
        }
      });

      // --- DISTANCE, SPEED & ENGINE LOAD BATTERY DRAIN ---
      let distTraveledKm = (Math.abs(speed) * deltaSec) / 1000;
      let batteryDrain = 0;
      
      const isBoardOn = (currentG.isBoardPowered ?? true) && currentG.currentBatteryKm > 0;
      if (isBoardOn) {
        // Base standby idle drain just for levitation field & LEDs: 0.00003 KM per second (~10h standby)
        const standbyDrain = deltaSec * 0.00003;
        
        if (currentG.isMounted) {
          // Engine load factor: proportional to current speed ratio, throttle demand (keyForward), and overdrive
          const maxSpeedMs = effectiveMaxSpeedWithBoost / 3.6;
          const speedRatio = maxSpeedMs > 0 ? Math.min(2.0, Math.abs(speed) / maxSpeedMs) : 0;
          const throttleLoad = keyForward ? 1.12 : 1.0;
          const overdriveLoad = isOverdriveEngaged ? 2.2 : 1.0;
          
          // Realistic base drain rate based on effective max autonomy
          const baseDrainRate = effectiveAutonomyKm > 0 ? (1.0 / effectiveAutonomyKm) : 0.05;
          
          // Load factor: at 0 speed (standing mounted) = 0.1, at normal cruising = ~1.0, at top speed = ~1.2
          const speedFactor = Math.abs(speed) > 0.5 ? (0.25 + speedRatio * 0.85) : 0.1;
          const loadMultiplier = speedFactor * throttleLoad * overdriveLoad;
          
          // Distance-based drain + standby field draw
          batteryDrain = (distTraveledKm * baseDrainRate * loadMultiplier) + standbyDrain;
        } else {
          // Just standby drain when unmounted but turned on
          batteryDrain = standbyDrain;
        }

        // Helmet accessory bonus (-15% battery drain)
        if ((currentG.equippedAccessoryIds || []).includes(0)) {
          batteryDrain *= 0.85;
        }

        // Apply Power Coupling Leak Multiplier based on health (1.0x at 100% health up to 1.3x at 0% health)
        const parts = currentG.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 };
        const couplingLeakFactor = 1.0 + 0.3 * (1.0 - parts.coupling / 100);
        batteryDrain *= couplingLeakFactor;

        // Apply Driving Mode multiplier (Eco: 0.75x, Standard: 1.0x, Sport: 1.25x)
        batteryDrain *= modeBatteryDrainMult;
      }

      let batteryRegen = 0;
      if (currentG.isMounted && (keyBack || (currentG.throttlePercent ?? 0) < 0 || ((currentG.throttlePercent ?? 0) === 0 && Math.abs(speed) > 1.5))) {
        const baseDrainRate = effectiveAutonomyKm > 0 ? (1.0 / effectiveAutonomyKm) : 0.05;
        batteryRegen = distTraveledKm * baseDrainRate * 0.7 + deltaSec * 0.0004 * Math.abs(speed);
      }

      accumulatedDistKm += distTraveledKm;
      accumulatedBatteryDrain += batteryDrain;
      accumulatedBatteryRegen += batteryRegen;

      // Throttle React state dispatch to ~16Hz (every ~60ms) to ensure smooth 60fps physics & avoid UI stutter
      const shouldSyncState = (now - lastStateSyncTime >= 60) || isNearServiceStationZone !== currentG.isNearServiceStation;

      if (shouldSyncState) {
        lastStateSyncTime = now;
        const flushDistKm = accumulatedDistKm;
        const flushDrain = accumulatedBatteryDrain;
        const flushRegen = accumulatedBatteryRegen;
        accumulatedDistKm = 0;
        accumulatedBatteryDrain = 0;
        accumulatedBatteryRegen = 0;

        setGameState((prev) => {
          const newSessionKm = prev.sessionDistanceKm + flushDistKm;
          const newTotalKm = prev.totalOdometerKm + flushDistKm;
          
          let calculatedBattery = isBoardOn 
            ? (equippedBoard.isIndestructible ? effectiveAutonomyKm : Math.min(effectiveAutonomyKm, Math.max(0, prev.currentBatteryKm - flushDrain + flushRegen)))
            : prev.currentBatteryKm;

          // REAL-TIME EV STATION CHARGING RECHARGE
          let isStillCharging = prev.isCharging;
          let moneyDeduction = 0;

          if (prev.isCharging) {
            const kwSpeed = prev.chargingKwSpeed || 150;
            const pricePerKwh = kwSpeed === 350 ? 0.75 : (kwSpeed === 22 ? 0.25 : 0.45);
            const kwhAdded = (kwSpeed / 3600) * (now - lastStateSyncTime + 60) / 1000;
            const chargeKm = kwhAdded * 8.0;
            moneyDeduction = kwhAdded * pricePerKwh;

            if (prev.money >= moneyDeduction) {
              calculatedBattery = Math.min(effectiveAutonomyKm, calculatedBattery + chargeKm);
              if (calculatedBattery >= effectiveAutonomyKm) {
                isStillCharging = false; // Battery 100% full
              }
            } else {
              isStillCharging = false; // Insufficient funds
            }
          }

          const safeBattery = Math.min(effectiveAutonomyKm, Math.max(0, calculatedBattery));
          const newProgress = effectiveAutonomyKm > 0 ? safeBattery / effectiveAutonomyKm : 1;

          // Economy Rule: Dynamic reward per 100m based on speed
          const prev100m = Math.floor(prev.totalOdometerKm / 0.1);
          const new100m = Math.floor(newTotalKm / 0.1);
          let earnedMoney = 0;
          if (new100m > prev100m) {
            const numBlocks = new100m - prev100m;
            const currentKmh = Math.abs(speed) * 3.6;
            let blockReward = 0;
            if (currentKmh < 20) {
              blockReward = 0;
            } else if (isOverdriveEngaged || currentKmh >= 200) {
              blockReward = 100;
            } else if (currentKmh < 100) {
              blockReward = Math.floor(50 * ((currentKmh - 20) / 80));
            } else {
              blockReward = Math.floor(50 + 50 * ((currentKmh - 100) / 100));
            }
            earnedMoney = blockReward * numBlocks;
          }

          // Parts Degradation
          const equippedId = prev.equippedHoverboardId ?? 0;
          const bDef = HOVERBOARD_MODELS[equippedId] || HOVERBOARD_MODELS[0];
          const isIndestructible = bDef.isIndestructible || equippedId === 12 || equippedId === 13;

          const prevParts = isIndestructible
            ? { thruster: 100, levitation: 100, coupling: 100 }
            : (prev.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 });

          let newParts = { ...prevParts };
          if (isIndestructible) {
            newParts = { thruster: 100, levitation: 100, coupling: 100 };
          } else if (currentG.isMounted && flushDistKm > 0) {
            newParts = {
              thruster: Math.max(0, prevParts.thruster - flushDistKm * 3.0),
              levitation: Math.max(0, prevParts.levitation - flushDistKm * 2.5),
              coupling: Math.max(0, prevParts.coupling - flushDistKm * 3.5),
            };
          }

          const finalHealth = isIndestructible ? 100 : Math.round((newParts.thruster + newParts.levitation + newParts.coupling) / 3);
          const finalIsMounted = prev.isMounted;

          // Physics Debug State Update
          const currentFallStatus: 'STABLE' | 'RAGDOLL_IMPACT' | 'DISMOUNTED' | 'BOUNDARY_HIT' | 'BALANCING' = 
            !finalIsMounted
              ? 'DISMOUNTED'
              : (prev.isRagdoll
                ? 'RAGDOLL_IMPACT'
                : (isNearWall
                  ? 'BOUNDARY_HIT'
                  : (Math.abs(targetRoll) > 0.15 || Math.abs(targetPitch) > 0.15 ? 'BALANCING' : 'STABLE')));

          const currentGForce = parseFloat((1.0 + Math.abs(speed) / 12.0 + (prev.isRagdoll ? 3.5 : 0)).toFixed(1));

          const newOdometers = { ...prev.hoverboardOdometers };
          newOdometers[equippedId] = (newOdometers[equippedId] || 0) + flushDistKm;

          const updatedConditions = { ...(prev.hoverboardConditions || {}), [equippedId]: newParts };
          const updatedHealths = { ...(prev.hoverboardHealths || {}), [equippedId]: finalHealth };

          const updatedMoney = Math.max(0, prev.money + (earnedMoney > 0 ? earnedMoney : 0) - moneyDeduction);

          return {
            ...prev,
            sessionDistanceKm: newSessionKm,
            totalOdometerKm: newTotalKm,
            hoverboardOdometers: newOdometers,
            hoverboardConditions: updatedConditions,
            hoverboardHealths: updatedHealths,
            currentBatteryKm: safeBattery,
            chargingProgress: newProgress,
            isCharging: isStillCharging,
            money: updatedMoney,
            playerSpeedKmh: Math.abs(speed) * 3.6,
            playerPosition: { x: posX, y: posY, z: posZ },
            playerRotation: rotationAngle,
            isOverdriveActive: isOverdriveEngaged,
            overdriveEnergy: nextOverdriveEnergy,
            partsCondition: newParts,
            boardHealth: finalHealth,
            isBoardPowered: prev.isBoardPowered ?? true,
            isMounted: finalIsMounted,
            physicsDebug: {
              collisionBoundaryAlert: isBoundaryAlert,
              distanceToBoundary: Math.round(minBoundaryDist),
              impactForceG: currentGForce,
              fallStatus: currentFallStatus,
              autoFallOnCollision: prev.physicsDebug?.autoFallOnCollision ?? true,
              nearObstacle: isNearWall,
            },
          };
        });
      }

      // --- DYNAMIC HOVERBOARD LED CUSTOMIZATION COLOR ---
      // (Authoritatively handled at the top of the animation loop for low energy warnings and boost animations)

      // --- ACCESSORY VISIBILITY UPDATE ---
      const activeAccessories = currentG.equippedAccessoryIds || [];
      helmetGroup.visible = activeAccessories.includes(0);
      gogglesGroup.visible = activeAccessories.includes(1);
      backpackGroup.visible = activeAccessories.includes(2);
      aileronGroup.visible = activeAccessories.includes(3);

      // --- SPATIAL AUDIO SYSTEM UPDATE ---
      if (isPausedRef.current) {
        audioEngine.stopAllGameSounds();
      } else {
        const isBoardPoweredOn = (currentG.isBoardPowered ?? true) && currentG.currentBatteryKm > 0;
        audioEngine.updateEngineSpatial(
          currentG.equippedHoverboardId,
          posX, posY, posZ,
          camera.position.x, camera.position.y, camera.position.z,
          Math.abs(speed) * 3.6, equippedBoard.maxSpeedKmh,
          currentG.isMounted && isBoardPoweredOn, currentG.isRagdoll,
          equippedBoard.floatingHeightCm || 10
        );

        if (!currentG.isMounted) {
          // Footstep on pavement when walking
          if (keyForward || keyBack || keyLeft || keyRight) {
            audioEngine.playFootstepOnPavement(
              posX, posY, posZ,
              camera.position.x, camera.position.y, camera.position.z,
              3.2
            );
          }
        }

        // Electric charging station audio
        audioEngine.updateChargingSound(
          currentG.isCharging,
          posX, posY, posZ,
          camera.position.x, camera.position.y, camera.position.z
        );

        // Dynamic Weather Ambient Audio (Rain, Wind, Fog)
        audioEngine.updateWeatherAmbient(
          currentG.weather,
          Math.abs(speed) * 3.6
        );
      }

      renderer.render(scene, camera);
    };

    const animId = requestAnimationFrame(animate);

    // --- RESIZE HANDLER ---
    const handleResize = () => {
      if (!containerRef.current) return;
      const newW = containerRef.current.clientWidth;
      const newH = containerRef.current.clientHeight;
      camera.aspect = newW / newH;
      camera.updateProjectionMatrix();
      renderer.setSize(newW, newH);
    };

    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      domElem.removeEventListener('mousedown', handleMouseDown);
      domElem.removeEventListener('mouseup', handleMouseUp);
      domElem.removeEventListener('click', handleCanvasClick);
      domElem.removeEventListener('wheel', handleWheel);
      domElem.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      renderer.dispose();
    };
  }, []);

  // --- DYNAMIC CSS LIGHTING FILTER & ATMOSPHERIC OVERLAY ---
  const getCssLightingFilter = (tod: number, weather: string) => {
    let filterStr = '';
    let overlayGradient = '';

    if (tod >= 6 && tod < 11) {
      // Morning Dawn
      filterStr = 'brightness(104%) saturate(112%) sepia(12%) hue-rotate(-6deg)';
      overlayGradient = 'bg-gradient-to-b from-amber-500/20 via-sky-400/10 to-transparent';
    } else if (tod >= 11 && tod < 17) {
      // Noon Daylight
      filterStr = 'brightness(108%) saturate(115%) contrast(102%)';
      overlayGradient = 'bg-gradient-to-b from-sky-400/12 via-amber-200/5 to-transparent';
    } else if (tod >= 17 && tod < 20) {
      // Sunset Dusk
      filterStr = 'brightness(96%) saturate(130%) sepia(22%) hue-rotate(-16deg)';
      overlayGradient = 'bg-gradient-to-b from-purple-900/35 via-orange-600/25 to-amber-500/15';
    } else {
      // Cyber Night
      filterStr = 'brightness(92%) saturate(125%) contrast(106%) hue-rotate(8deg)';
      overlayGradient = 'bg-gradient-to-b from-indigo-950/45 via-blue-900/25 to-purple-950/35';
    }

    if (weather === 'rain') {
      filterStr += ' contrast(108%) brightness(92%)';
    } else if (weather === 'fog') {
      filterStr += ' contrast(94%) brightness(95%) saturate(85%)';
    }

    return { filterStr, overlayGradient };
  };

  const { filterStr, overlayGradient } = getCssLightingFilter(gameState.timeOfDay, gameState.weather);

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-black">
      {/* Dynamic Sky & Atmospheric Lighting Ambient Overlay */}
      <div 
        className={`absolute inset-0 pointer-events-none transition-all duration-1000 ease-in-out z-10 ${overlayGradient}`} 
      />

      {/* Three.js Canvas Container with CSS Filter Transition */}
      <div 
        ref={containerRef} 
        className="w-full h-full cursor-crosshair transition-[filter] duration-1000 ease-in-out" 
        style={{ filter: filterStr }}
      />
    </div>
  );
};
