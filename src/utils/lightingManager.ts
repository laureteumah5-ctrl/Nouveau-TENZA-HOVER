import * as THREE from 'three';

export interface StreetlightData {
  posX: number;
  posZ: number;
  lampMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  light: THREE.PointLight;
  poleGroup: THREE.Group;
}

export interface StreetlightCollider {
  x: number;
  z: number;
  radius: number;
}

export class LightingManager {
  private streetlights: StreetlightData[] = [];
  private colliders: StreetlightCollider[] = [];

  public clear() {
    this.streetlights = [];
    this.colliders = [];
  }

  public registerStreetlight(
    posX: number,
    posZ: number,
    armDirX: number,
    armDirZ: number,
    cityGroup: THREE.Group
  ): { streetlight: StreetlightData; collider: StreetlightCollider } {
    const poleGroup = new THREE.Group();
    poleGroup.position.set(posX, 0, posZ);

    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.85,
      roughness: 0.3,
    });

    // 1. Heavy Base Flange Plate
    const baseGeo = new THREE.CylinderGeometry(0.35, 0.45, 0.6, 8);
    const baseMesh = new THREE.Mesh(baseGeo, darkMetalMat);
    baseMesh.position.y = 0.3;
    poleGroup.add(baseMesh);

    // 2. Vertical Tapered Mast Pole
    const mastGeo = new THREE.CylinderGeometry(0.1, 0.18, 7.2, 10);
    const mastMesh = new THREE.Mesh(mastGeo, darkMetalMat);
    mastMesh.position.y = 3.6;
    poleGroup.add(mastMesh);

    // 3. Overhanging Arm Extension over Road
    const armLen = 2.2;
    const armGeo = new THREE.BoxGeometry(0.12, 0.12, armLen);
    const armMesh = new THREE.Mesh(armGeo, darkMetalMat);
    const angle = Math.atan2(armDirX, armDirZ);
    armMesh.rotation.y = angle;
    armMesh.position.set(armDirX * (armLen / 2), 7.1, armDirZ * (armLen / 2));
    poleGroup.add(armMesh);

    // 4. Streetlight Head Housing
    const headGeo = new THREE.BoxGeometry(0.5, 0.15, 0.9);
    const headMesh = new THREE.Mesh(headGeo, darkMetalMat);
    headMesh.rotation.y = angle;
    const tipX = armDirX * armLen;
    const tipZ = armDirZ * armLen;
    headMesh.position.set(tipX, 7.05, tipZ);
    poleGroup.add(headMesh);

    // 5. LED Emissive Light Fixture Panel
    const lensGeo = new THREE.PlaneGeometry(0.4, 0.75);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0x333333 }); // Dimmable bulb
    const lensMesh = new THREE.Mesh(lensGeo, lampMat);
    lensMesh.rotation.x = Math.PI / 2;
    lensMesh.rotation.z = angle;
    lensMesh.position.set(tipX, 6.97, tipZ);
    poleGroup.add(lensMesh);

    // 6. Ground Light Pool Disc on Asphalt
    const poolGeo = new THREE.PlaneGeometry(14, 14);
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const poolMesh = new THREE.Mesh(poolGeo, glowMat);
    poolMesh.rotation.x = -Math.PI / 2;
    poolMesh.position.set(tipX, 0.04, tipZ);
    poleGroup.add(poolMesh);

    // 7. Point Light Source for 3D Night Road Illumination
    const pLight = new THREE.PointLight(0xffe082, 0, 38);
    pLight.position.set(tipX, 6.8, tipZ);
    poleGroup.add(pLight);

    cityGroup.add(poleGroup);

    const data: StreetlightData = {
      posX: posX + tipX,
      posZ: posZ + tipZ,
      lampMat,
      glowMat,
      light: pLight,
      poleGroup,
    };

    const collider: StreetlightCollider = {
      x: posX,
      z: posZ,
      radius: 0.6, // Physical pole collision radius
    };

    this.streetlights.push(data);
    this.colliders.push(collider);

    return { streetlight: data, collider };
  }

  public getColliders(): StreetlightCollider[] {
    return this.colliders;
  }

  public update(
    timeOfDay: number,
    weather: 'clear' | 'rain' | 'fog',
    playerX: number,
    playerZ: number
  ) {
    let nightFactor = 0;
    if (timeOfDay >= 19.5 || timeOfDay < 5.5) {
      nightFactor = 1.0;
    } else if (timeOfDay >= 18.0 && timeOfDay < 19.5) {
      nightFactor = (timeOfDay - 18.0) / 1.5;
    } else if (timeOfDay >= 5.5 && timeOfDay < 7.0) {
      nightFactor = 1.0 - (timeOfDay - 5.5) / 1.5;
    }

    if (weather === 'rain' || weather === 'fog') {
      nightFactor = Math.max(0.6, nightFactor);
    }

    const isNight = nightFactor > 0.05;

    // Fast-path: Update lamp emissive and ground decals
    for (let i = 0; i < this.streetlights.length; i++) {
      const sl = this.streetlights[i];
      if (isNight) {
        sl.lampMat.color.setHex(0xfff3b0);
        sl.glowMat.opacity = 0.65 * nightFactor;
      } else {
        sl.lampMat.color.setHex(0x333333);
        sl.glowMat.opacity = 0;
        if (sl.light.visible) sl.light.visible = false;
      }
    }

    if (!isNight) return;

    // Allocation-free top-4 closest search (max 4 active PointLights to avoid WebGL overhead)
    let d0 = 6400, d1 = 6400, d2 = 6400, d3 = 6400; // 80m squared
    let i0 = -1, i1 = -1, i2 = -1, i3 = -1;

    for (let i = 0; i < this.streetlights.length; i++) {
      const sl = this.streetlights[i];
      const dx = sl.posX - playerX;
      const dz = sl.posZ - playerZ;
      if (Math.abs(dx) > 80 || Math.abs(dz) > 80) continue;
      const dSq = dx * dx + dz * dz;

      if (dSq < d0) {
        d3 = d2; i3 = i2;
        d2 = d1; i2 = i1;
        d1 = d0; i1 = i0;
        d0 = dSq; i0 = i;
      } else if (dSq < d1) {
        d3 = d2; i3 = i2;
        d2 = d1; i2 = i1;
        d1 = dSq; i1 = i;
      } else if (dSq < d2) {
        d3 = d2; i3 = i2;
        d2 = dSq; i2 = i;
      } else if (dSq < d3) {
        d3 = dSq; i3 = i;
      }
    }

    const intensity = 8.0 * nightFactor;
    for (let i = 0; i < this.streetlights.length; i++) {
      const sl = this.streetlights[i];
      const isActive = i === i0 || i === i1 || i === i2 || i === i3;
      if (isActive) {
        if (!sl.light.visible) sl.light.visible = true;
        sl.light.intensity = intensity;
      } else if (sl.light.visible) {
        sl.light.visible = false;
      }
    }
  }
}

export const lightingManager = new LightingManager();
