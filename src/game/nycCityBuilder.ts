import * as THREE from 'three';
import { NPCS_LIST } from '../data/npcs';

export interface NYCBuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  bx: number;
  bz: number;
}

export interface NYCTreeCollider {
  x: number;
  z: number;
  radius: number;
}

export interface NYCCityBuildResult {
  cityGroup: THREE.Group;
  buildingColliders: NYCBuildingCollider[];
  treeColliders: NYCTreeCollider[];
  steamParticles: THREE.Points[];
  animatedCrownSpires: THREE.Mesh[];
  animatedWindowMaterials: THREE.MeshBasicMaterial[];
}

export function buildRealisticNYCCity(
  scene: THREE.Scene,
  chargingStations: THREE.Vector3[],
  CITY_SIZE: number = 1200,
  BLOCK_SIZE: number = 60,
  ROAD_WIDTH: number = 24
): NYCCityBuildResult {
  const cityGroup = new THREE.Group();
  scene.add(cityGroup);

  const buildingColliders: NYCBuildingCollider[] = [];
  const treeColliders: NYCTreeCollider[] = [];
  const steamParticles: THREE.Points[] = [];
  const animatedCrownSpires: THREE.Mesh[] = [];
  const animatedWindowMaterials: THREE.MeshBasicMaterial[] = [];

  // ==========================================
  // 1. REUSABLE REALISTIC MATERIALS (NYC PALETTE)
  // ==========================================
  // Ground & Roads
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x1e2229,
    roughness: 0.88,
    metalness: 0.08,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0x8a929e,
    roughness: 0.75,
    metalness: 0.05,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x5a6370,
    roughness: 0.8,
  });
  const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const whiteMarkingMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  // NYC Buildings Materials
  const limestoneArtDecoMat = new THREE.MeshStandardMaterial({
    color: 0x9ca3af,
    roughness: 0.65,
    metalness: 0.15,
  });
  const warmGraniteMat = new THREE.MeshStandardMaterial({
    color: 0x78716c,
    roughness: 0.7,
    metalness: 0.1,
  });
  const darkBrownstoneMat = new THREE.MeshStandardMaterial({
    color: 0x6c3b2a,
    roughness: 0.82,
    metalness: 0.05,
  });
  const redBrickMat = new THREE.MeshStandardMaterial({
    color: 0x854332,
    roughness: 0.85,
    metalness: 0.05,
  });
  const glassTowerMat = new THREE.MeshStandardMaterial({
    color: 0x173153,
    roughness: 0.15,
    metalness: 0.88,
  });
  const modernOfficeMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.5,
    metalness: 0.35,
  });
  const metalTrimMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.3,
    metalness: 0.85,
  });

  // Windows & Night Lights
  const warmWindowMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const blueWindowMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
  const whiteWindowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  animatedWindowMaterials.push(warmWindowMat, blueWindowMat, whiteWindowMat);

  // Props Materials (Yellow Cab, Subway, Water Tank, Greenery)
  const taxiYellowMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.35,
    metalness: 0.2,
  });
  const taxiBlackMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.6,
  });
  const taxiWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const subwayGreenMat = new THREE.MeshStandardMaterial({
    color: 0x14532d,
    roughness: 0.5,
    metalness: 0.6,
  });
  const subwayGlobeMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const waterTankWoodMat = new THREE.MeshStandardMaterial({
    color: 0x713f12,
    roughness: 0.9,
    metalness: 0.05,
  });
  const waterTankLegsMat = new THREE.MeshStandardMaterial({
    color: 0x374151,
    roughness: 0.6,
    metalness: 0.7,
  });
  const treeTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x451a03,
    roughness: 0.9,
  });
  const treeFoliageMat = new THREE.MeshStandardMaterial({
    color: 0x15803d,
    roughness: 0.65,
  });
  const parkGrassMat = new THREE.MeshStandardMaterial({
    color: 0x166534,
    roughness: 0.95,
  });

  // ==========================================
  // 2. CITY GROUND PLANE & ASPHALT ROADS
  // ==========================================
  const groundGeo = new THREE.PlaneGeometry(CITY_SIZE, CITY_SIZE);
  const ground = new THREE.Mesh(groundGeo, asphaltMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  cityGroup.add(ground);

  // Helper to check if a block (bx, bz) contains a charging station or NPC
  const isStationOrNpcBlock = (bx: number, bz: number) => {
    for (const cPos of chargingStations) {
      if (Math.hypot(cPos.x - bx, cPos.z - bz) < 32) return true;
    }
    for (const npc of NPCS_LIST) {
      if (Math.hypot(npc.position.x - bx, npc.position.z - bz) < 32) return true;
    }
    return false;
  };

  // Build Road Grid with Manhattan Crosswalks & Yellow Lines
  for (let x = -CITY_SIZE / 2; x <= CITY_SIZE / 2; x += BLOCK_SIZE) {
    // North-South Avenue
    const roadNGeo = new THREE.PlaneGeometry(ROAD_WIDTH, CITY_SIZE);
    const roadNMesh = new THREE.Mesh(roadNGeo, asphaltMat);
    roadNMesh.rotation.x = -Math.PI / 2;
    roadNMesh.position.set(x, 0.015, 0);
    roadNMesh.receiveShadow = true;
    cityGroup.add(roadNMesh);

    // Double Yellow Centerline
    [-0.35, 0.35].forEach((offset) => {
      const lineGeo = new THREE.PlaneGeometry(0.22, CITY_SIZE);
      const lineMesh = new THREE.Mesh(lineGeo, yellowLineMat);
      lineMesh.rotation.x = -Math.PI / 2;
      lineMesh.position.set(x + offset, 0.025, 0);
      cityGroup.add(lineMesh);
    });

    // White Dashed Lane Dividers (2 lanes in each direction)
    [-5.5, 5.5].forEach((laneX) => {
      for (let dz = -CITY_SIZE / 2; dz < CITY_SIZE / 2; dz += 10) {
        const dashGeo = new THREE.PlaneGeometry(0.25, 4.5);
        const dashMesh = new THREE.Mesh(dashGeo, whiteMarkingMat);
        dashMesh.rotation.x = -Math.PI / 2;
        dashMesh.position.set(x + laneX, 0.024, dz + 5);
        cityGroup.add(dashMesh);
      }
    });
  }

  for (let z = -CITY_SIZE / 2; z <= CITY_SIZE / 2; z += BLOCK_SIZE) {
    // East-West Cross Street
    const roadEGeo = new THREE.PlaneGeometry(CITY_SIZE, ROAD_WIDTH);
    const roadEMesh = new THREE.Mesh(roadEGeo, asphaltMat);
    roadEMesh.rotation.x = -Math.PI / 2;
    roadEMesh.position.set(0, 0.015, z);
    roadEMesh.receiveShadow = true;
    cityGroup.add(roadEMesh);

    // Double Yellow Centerline
    [-0.35, 0.35].forEach((offset) => {
      const lineGeo = new THREE.PlaneGeometry(CITY_SIZE, 0.22);
      const lineMesh = new THREE.Mesh(lineGeo, yellowLineMat);
      lineMesh.rotation.x = -Math.PI / 2;
      lineMesh.position.set(0, 0.025, z + offset);
      cityGroup.add(lineMesh);
    });

    // White Dashed Lane Dividers
    [-5.5, 5.5].forEach((laneZ) => {
      for (let dx = -CITY_SIZE / 2; dx < CITY_SIZE / 2; dx += 10) {
        const dashGeo = new THREE.PlaneGeometry(4.5, 0.25);
        const dashMesh = new THREE.Mesh(dashGeo, whiteMarkingMat);
        dashMesh.rotation.x = -Math.PI / 2;
        dashMesh.position.set(dx + 5, 0.024, z + laneZ);
        cityGroup.add(dashMesh);
      }
    });
  }

  // ==========================================
  // 3. MANHATTAN ZEBRA CROSSWALKS AT INTERSECTIONS
  // ==========================================
  for (let ix = -CITY_SIZE / 2; ix <= CITY_SIZE / 2; ix += BLOCK_SIZE) {
    for (let iz = -CITY_SIZE / 2; iz <= CITY_SIZE / 2; iz += BLOCK_SIZE) {
      // 4 Crosswalks per intersection (North, South, East, West)
      // North Crosswalk
      for (let stripeX = -ROAD_WIDTH / 2 + 2; stripeX <= ROAD_WIDTH / 2 - 2; stripeX += 2.0) {
        const stripeGeo = new THREE.PlaneGeometry(1.2, 3.2);
        const stripe = new THREE.Mesh(stripeGeo, whiteMarkingMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.position.set(ix + stripeX, 0.028, iz - ROAD_WIDTH / 2 - 2.0);
        cityGroup.add(stripe);
      }
      // South Crosswalk
      for (let stripeX = -ROAD_WIDTH / 2 + 2; stripeX <= ROAD_WIDTH / 2 - 2; stripeX += 2.0) {
        const stripeGeo = new THREE.PlaneGeometry(1.2, 3.2);
        const stripe = new THREE.Mesh(stripeGeo, whiteMarkingMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.position.set(ix + stripeX, 0.028, iz + ROAD_WIDTH / 2 + 2.0);
        cityGroup.add(stripe);
      }
      // East Crosswalk
      for (let stripeZ = -ROAD_WIDTH / 2 + 2; stripeZ <= ROAD_WIDTH / 2 - 2; stripeZ += 2.0) {
        const stripeGeo = new THREE.PlaneGeometry(3.2, 1.2);
        const stripe = new THREE.Mesh(stripeGeo, whiteMarkingMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.position.set(ix + ROAD_WIDTH / 2 + 2.0, 0.028, iz + stripeZ);
        cityGroup.add(stripe);
      }
      // West Crosswalk
      for (let stripeZ = -ROAD_WIDTH / 2 + 2; stripeZ <= ROAD_WIDTH / 2 - 2; stripeZ += 2.0) {
        const stripeGeo = new THREE.PlaneGeometry(3.2, 1.2);
        const stripe = new THREE.Mesh(stripeGeo, whiteMarkingMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.position.set(ix - ROAD_WIDTH / 2 - 2.0, 0.028, iz + stripeZ);
        cityGroup.add(stripe);
      }
    }
  }

  // ==========================================
  // 4. REALISTIC NYC SKYSCRAPERS & STREETSCAPE
  // ==========================================
  const buildingGroup = new THREE.Group();
  cityGroup.add(buildingGroup);

  const blockInnerSize = BLOCK_SIZE - ROAD_WIDTH; // 36m sidewalk block

  for (let bx = -CITY_SIZE / 2 + BLOCK_SIZE / 2; bx < CITY_SIZE / 2; bx += BLOCK_SIZE) {
    for (let bz = -CITY_SIZE / 2 + BLOCK_SIZE / 2; bz < CITY_SIZE / 2; bz += BLOCK_SIZE) {
      if (Math.abs(bx % BLOCK_SIZE) < 8 || Math.abs(bz % BLOCK_SIZE) < 8) continue;

      const isPark =
        (Math.abs(bx) === 90 && Math.abs(bz) === 90) ||
        (Math.abs(bx) === 270 && Math.abs(bz) === 270) ||
        (bx === 90 && bz === -90);
      const isStationPlaza = isStationOrNpcBlock(bx, bz);

      if (isPark || isStationPlaza) {
        // --- CENTRAL PARK / OPEN STATION PLAZA ---
        const parkGeo = new THREE.BoxGeometry(blockInnerSize, 0.25, blockInnerSize);
        const park = new THREE.Mesh(parkGeo, isPark ? parkGrassMat : sidewalkMat);
        park.position.set(bx, 0.12, bz);
        park.receiveShadow = true;
        cityGroup.add(park);

        // Add 3D Trees & Concrete Planters on Plaza corners
        const treeOffsets = [
          { x: -13, z: -13 },
          { x: 13, z: -13 },
          { x: -13, z: 13 },
          { x: 13, z: 13 },
        ];
        treeOffsets.forEach((off) => {
          const treeX = bx + off.x;
          const treeZ = bz + off.z;

          const treeGroup = new THREE.Group();
          const trunkGeo = new THREE.CylinderGeometry(0.35, 0.5, 3.2, 8);
          const trunk = new THREE.Mesh(trunkGeo, treeTrunkMat);
          trunk.position.y = 1.6;
          treeGroup.add(trunk);

          const foliageGeo = new THREE.DodecahedronGeometry(2.4, 1);
          const foliage = new THREE.Mesh(foliageGeo, treeFoliageMat);
          foliage.position.y = 4.2;
          foliage.receiveShadow = true;
          treeGroup.add(foliage);

          treeGroup.position.set(treeX, 0, treeZ);
          cityGroup.add(treeGroup);

          treeColliders.push({ x: treeX, z: treeZ, radius: 1.0 });
        });
      } else {
        // --- REALISTIC NYC SIDEWALK SLAB ---
        const swGeo = new THREE.BoxGeometry(blockInnerSize, 0.3, blockInnerSize);
        const sw = new THREE.Mesh(swGeo, sidewalkMat);
        sw.position.set(bx, 0.15, bz);
        sw.receiveShadow = true;
        cityGroup.add(sw);

        // Choose NYC Architectural Archetype based on block hash
        const blockSeed = Math.sin(bx * 12.9898 + bz * 78.233) * 43758.5453;
        const rand = blockSeed - Math.floor(blockSeed);

        const bWidth = blockInnerSize - 8; // 28m width
        const bDepth = blockInnerSize - 8; // 28m depth

        if (rand < 0.28) {
          // ==========================================
          // ARCHETYPE 1: ART DECO EMPIRE STATE / CHRYSLER TOWER
          // ==========================================
          const towerGroup = new THREE.Group();
          towerGroup.position.set(bx, 0.3, bz);

          // Tier 1: Base podium (28m x 28m, height 32m)
          const tier1Height = 32;
          const tier1Geo = new THREE.BoxGeometry(bWidth, tier1Height, bDepth);
          const tier1 = new THREE.Mesh(tier1Geo, limestoneArtDecoMat);
          tier1.position.y = tier1Height / 2;
          tier1.receiveShadow = true;
          towerGroup.add(tier1);

          // Tier 2: Stepped setback (20m x 20m, height 28m)
          const tier2Height = 28;
          const tier2Geo = new THREE.BoxGeometry(bWidth - 8, tier2Height, bDepth - 8);
          const tier2 = new THREE.Mesh(tier2Geo, limestoneArtDecoMat);
          tier2.position.y = tier1Height + tier2Height / 2;
          tier2.receiveShadow = true;
          towerGroup.add(tier2);

          // Tier 3: Upper Crown (12m x 12m, height 22m)
          const tier3Height = 22;
          const tier3Geo = new THREE.BoxGeometry(bWidth - 16, tier3Height, bDepth - 16);
          const tier3 = new THREE.Mesh(tier3Geo, warmGraniteMat);
          tier3.position.y = tier1Height + tier2Height + tier3Height / 2;
          tier3.receiveShadow = true;
          towerGroup.add(tier3);

          // Art Deco Radio Spire / Needle Crown
          const spireGeo = new THREE.CylinderGeometry(0.2, 1.4, 24, 8);
          const spireMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
          const spire = new THREE.Mesh(spireGeo, spireMat);
          spire.position.y = tier1Height + tier2Height + tier3Height + 12;
          towerGroup.add(spire);
          animatedCrownSpires.push(spire);

          // Glowing Crown Beacon on Spire Top
          const beaconGeo = new THREE.SphereGeometry(0.8, 8, 8);
          const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
          const beacon = new THREE.Mesh(beaconGeo, beaconMat);
          beacon.position.y = tier1Height + tier2Height + tier3Height + 24;
          towerGroup.add(beacon);

          buildingGroup.add(towerGroup);

          buildingColliders.push({
            minX: bx - bWidth / 2,
            maxX: bx + bWidth / 2,
            minZ: bz - bDepth / 2,
            maxZ: bz + bDepth / 2,
            bx,
            bz,
          });
        } else if (rand < 0.58) {
          // ==========================================
          // ARCHETYPE 2: MODERN MANHATTAN GLASS SUPERTALL
          // ==========================================
          const towerHeight = 55 + Math.floor(rand * 50);
          const towerGeo = new THREE.BoxGeometry(bWidth, towerHeight, bDepth);
          const tower = new THREE.Mesh(towerGeo, glassTowerMat);
          tower.position.set(bx, towerHeight / 2 + 0.3, bz);
          tower.receiveShadow = true;
          buildingGroup.add(tower);

          // Rooftop Mechanical Enclosure & Communication Antennas
          const roofMechGeo = new THREE.BoxGeometry(bWidth * 0.6, 6, bDepth * 0.6);
          const roofMech = new THREE.Mesh(roofMechGeo, metalTrimMat);
          roofMech.position.set(bx, towerHeight + 3.3, bz);
          buildingGroup.add(roofMech);

          const antGeo = new THREE.CylinderGeometry(0.1, 0.25, 12, 6);
          const ant = new THREE.Mesh(antGeo, metalTrimMat);
          ant.position.set(bx, towerHeight + 12, bz);
          buildingGroup.add(ant);

          buildingColliders.push({
            minX: bx - bWidth / 2,
            maxX: bx + bWidth / 2,
            minZ: bz - bDepth / 2,
            maxZ: bz + bDepth / 2,
            bx,
            bz,
          });
        } else if (rand < 0.82) {
          // ==========================================
          // ARCHETYPE 3: MIDTOWN OFFICE BUILDING WITH NYC CEDAR WATER TANK
          // ==========================================
          const midHeight = 35 + Math.floor(rand * 25);
          const bGeo = new THREE.BoxGeometry(bWidth, midHeight, bDepth);
          const bMesh = new THREE.Mesh(bGeo, modernOfficeMat);
          bMesh.position.set(bx, midHeight / 2 + 0.3, bz);
          bMesh.receiveShadow = true;
          buildingGroup.add(bMesh);

          // Iconic NYC Wooden Cedar Water Tank on Roof
          const waterTankGroup = new THREE.Group();
          waterTankGroup.position.set(bx + 4, midHeight + 0.3, bz + 4);

          // 4 Stilt Legs
          const legGeo = new THREE.BoxGeometry(0.2, 3.5, 0.2);
          [-1.2, 1.2].forEach((lx) => {
            [-1.2, 1.2].forEach((lz) => {
              const leg = new THREE.Mesh(legGeo, waterTankLegsMat);
              leg.position.set(lx, 1.75, lz);
              waterTankGroup.add(leg);
            });
          });

          // Wooden Cylinder Body
          const tankGeo = new THREE.CylinderGeometry(1.8, 1.8, 3.2, 12);
          const tank = new THREE.Mesh(tankGeo, waterTankWoodMat);
          tank.position.y = 5.1;
          waterTankGroup.add(tank);

          // Conical Roof
          const roofGeo = new THREE.ConeGeometry(2.1, 1.4, 12);
          const roof = new THREE.Mesh(roofGeo, waterTankWoodMat);
          roof.position.y = 7.4;
          waterTankGroup.add(roof);

          buildingGroup.add(waterTankGroup);

          buildingColliders.push({
            minX: bx - bWidth / 2,
            maxX: bx + bWidth / 2,
            minZ: bz - bDepth / 2,
            maxZ: bz + bDepth / 2,
            bx,
            bz,
          });
        } else {
          // ==========================================
          // ARCHETYPE 4: NYC BROWNSTONE / PRE-WAR APARTMENTS
          // ==========================================
          const brownHeight = 20 + Math.floor(rand * 12);
          const brownMat = rand > 0.9 ? darkBrownstoneMat : redBrickMat;
          const bGeo = new THREE.BoxGeometry(bWidth, brownHeight, bDepth);
          const bMesh = new THREE.Mesh(bGeo, brownMat);
          bMesh.position.set(bx, brownHeight / 2 + 0.3, bz);
          bMesh.receiveShadow = true;
          buildingGroup.add(bMesh);

          // Decorative Roof Cornice Trim
          const corniceGeo = new THREE.BoxGeometry(bWidth + 0.8, 1.2, bDepth + 0.8);
          const cornice = new THREE.Mesh(corniceGeo, metalTrimMat);
          cornice.position.set(bx, brownHeight + 0.9, bz);
          buildingGroup.add(cornice);

          // Exterior Metal Fire Escapes on Facade
          for (let fy = 4; fy < brownHeight - 2; fy += 4) {
            const escapeGeo = new THREE.BoxGeometry(bWidth * 0.4, 0.4, 1.6);
            const escapeMesh = new THREE.Mesh(escapeGeo, metalTrimMat);
            escapeMesh.position.set(bx, fy, bz + bDepth / 2 + 0.8);
            buildingGroup.add(escapeMesh);
          }

          buildingColliders.push({
            minX: bx - bWidth / 2,
            maxX: bx + bWidth / 2,
            minZ: bz - bDepth / 2,
            maxZ: bz + bDepth / 2,
            bx,
            bz,
          });
        }

        // ==========================================
        // 5. NYC STREET PROPS: YELLOW CABS & SUBWAY ENTRANCES
        // ==========================================
        // Spawn NYC Yellow Cabs on curbs
        if (rand > 0.45) {
          const cabGroup = new THREE.Group();
          // Cab Body
          const cabBodyGeo = new THREE.BoxGeometry(2.1, 0.9, 4.4);
          const cabBody = new THREE.Mesh(cabBodyGeo, taxiYellowMat);
          cabBody.position.y = 0.65;
          cabBody.castShadow = true;
          cabGroup.add(cabBody);

          // Cab Cabin Roof
          const cabRoofGeo = new THREE.BoxGeometry(1.8, 0.7, 2.2);
          const cabRoof = new THREE.Mesh(cabRoofGeo, taxiBlackMat);
          cabRoof.position.set(0, 1.45, -0.2);
          cabGroup.add(cabRoof);

          // Taxi Rooftop Advertisement Sign
          const taxiSignGeo = new THREE.BoxGeometry(1.1, 0.35, 0.8);
          const taxiSign = new THREE.Mesh(taxiSignGeo, taxiWhiteMat);
          taxiSign.position.set(0, 1.95, -0.2);
          cabGroup.add(taxiSign);

          // Wheels
          const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.3, 8);
          wheelGeo.rotateZ(Math.PI / 2);
          [-0.95, 0.95].forEach((wx) => {
            [-1.3, 1.3].forEach((wz) => {
              const wheel = new THREE.Mesh(wheelGeo, taxiBlackMat);
              wheel.position.set(wx, 0.35, wz);
              cabGroup.add(wheel);
            });
          });

          // Park on curb facing avenue
          const side = rand > 0.7 ? 1 : -1;
          cabGroup.position.set(bx + side * (blockInnerSize / 2 + 3.2), 0, bz + 4);
          cityGroup.add(cabGroup);
        }

        // Spawn Classic NYC Subway Entrances on sidewalk corners
        if (rand < 0.22) {
          const subGroup = new THREE.Group();
          const railGeo = new THREE.BoxGeometry(2.4, 1.1, 3.6);
          const rail = new THREE.Mesh(railGeo, subwayGreenMat);
          rail.position.y = 0.55;
          subGroup.add(rail);

          // Glowing Green Globe Lamp
          const globePostGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.8, 6);
          const globePost = new THREE.Mesh(globePostGeo, subwayGreenMat);
          globePost.position.set(-1.1, 1.4, -1.6);
          subGroup.add(globePost);

          const globeGeo = new THREE.SphereGeometry(0.35, 8, 8);
          const globe = new THREE.Mesh(globeGeo, subwayGlobeMat);
          globe.position.set(-1.1, 2.9, -1.6);
          subGroup.add(globe);

          subGroup.position.set(bx - 14, 0.3, bz - 14);
          cityGroup.add(subGroup);
        }
      }
    }
  }

  // ==========================================
  // 6. NYC STEAM VENTS (RISING STEAM PARTICLES)
  // ==========================================
  const steamLocations = [
    new THREE.Vector3(15, 0.05, 15),
    new THREE.Vector3(-45, 0.05, 75),
    new THREE.Vector3(135, 0.05, -45),
    new THREE.Vector3(-105, 0.05, -105),
  ];

  const steamSharedMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.35,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    sizeAttenuation: true,
  });

  steamLocations.forEach((sPos) => {
    // Steam Pipe Manhole Marker
    const manholeGeo = new THREE.CylinderGeometry(0.6, 0.6, 0.1, 12);
    const manholeMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 });
    const manhole = new THREE.Mesh(manholeGeo, manholeMat);
    manhole.position.copy(sPos);
    cityGroup.add(manhole);

    // Steam Particle Cloud
    const particleCount = 45;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      pPos[i * 3] = sPos.x + (Math.random() - 0.5) * 0.8;
      pPos[i * 3 + 1] = sPos.y + Math.random() * 4.5;
      pPos[i * 3 + 2] = sPos.z + (Math.random() - 0.5) * 0.8;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const steamPoints = new THREE.Points(pGeo, steamSharedMat);
    cityGroup.add(steamPoints);
    steamParticles.push(steamPoints);
  });

  return {
    cityGroup,
    buildingColliders,
    treeColliders,
    steamParticles,
    animatedCrownSpires,
    animatedWindowMaterials,
  };
}
