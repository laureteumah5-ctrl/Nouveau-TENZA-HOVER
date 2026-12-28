// Every collider of the real map (city, highway, districts, stations…), built
// as the game does, without a screen. A few seconds; built once.
import './headless';
import * as THREE from 'three';
import { CollisionWorld } from '../../src/game/engine/CollisionSystem';
import { buildCity } from '../../src/game/world/CityBuilder';
import { buildHighway } from '../../src/game/world/HighwayBuilder';
import { buildErables } from '../../src/game/world/ErablesBuilder';
import { buildResidential } from '../../src/game/world/ResidentialBuilder';
import { buildSpeedSigns } from '../../src/game/world/SpeedSignBuilder';
import { buildStations } from '../../src/game/world/StationBuilder';
import { buildParkings } from '../../src/game/world/ParkingBuilder';
import { buildCityWashes } from '../../src/game/world/CityWashBuilder';
import { buildPlowDepot } from '../../src/game/world/PlowDepotBuilder';
import { buildHospital } from '../../src/game/world/HospitalBuilder';
import { buildPolice } from '../../src/game/world/PoliceBuilder';
import { buildMetro } from '../../src/game/world/MetroBuilder';
import { buildGasStations } from '../../src/game/world/GasStationBuilder';

let world: CollisionWorld | null = null;
export function fullWorld(): CollisionWorld {
  if (world) return world;
  const w = (world = new CollisionWorld()), scene = () => new THREE.Scene(), o = { shadows: false };
  const parts: Record<string, () => unknown> = {
    city: () => buildCity(scene(), w, { ...o, skyline: false }), highway: () => buildHighway(scene(), w, { ...o, detail: 0.35 } as Parameters<typeof buildHighway>[2]),
    erables: () => buildErables(scene(), w, { ...o, detail: 0.6 }), residential: () => buildResidential(scene(), w, { ...o, detail: 0.6 }),
    signs: () => buildSpeedSigns(scene(), w), stations: () => buildStations(scene(), w, o), parkings: () => buildParkings(scene(), w, o as Parameters<typeof buildParkings>[2]),
    washes: () => buildCityWashes(scene(), w, o), depot: () => buildPlowDepot(scene(), w, o), hospital: () => buildHospital(scene(), w, o),
    police: () => buildPolice(scene(), w, o), gas: () => buildGasStations(scene(), w, o), metro: () => buildMetro(scene(), w, o),
  };
  for (const [name, f] of Object.entries(parts)) {
    try {
      f();
    } catch (e) {
      throw new Error(`${name}: ${(e as Error).stack}`);
    }
  }
  return w;
}
