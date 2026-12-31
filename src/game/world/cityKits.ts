// The towns drawn from open data (YaoundeBuilder): what each one brings.
import { AIRPORTS } from '../../data/airports';
import { YAOUNDE } from '../../data/yaounde';
import { DAKAR, DKR_PLATEAU, DKR, DKR_SEA } from '../../data/dakar';
import { DKR_STORES, YDE_STORES } from '../../data/yaoundeStores';
import { dakarStoresView, yaoundeStoresView } from './YaoundeStores';
import type { CityKit } from './YaoundeBuilder';
import { townHospitals } from '../../data/yaoundePlaces';

export const YAOUNDE_KIT: CityKit = {
  name: 'yaounde', city: YAOUNDE, air: AIRPORTS.yaounde.terminal, door: AIRPORTS.yaounde.door,
  stores: YDE_STORES, storesView: yaoundeStoresView, hospitals: () => townHospitals('yaounde'),
  // (round the Poste Centrale)
  centre: [-150, 0, 650, 1500],
};
export const DAKAR_KIT: CityKit = {
  name: 'dakar', city: DAKAR, air: AIRPORTS.dakar.terminal, door: AIRPORTS.dakar.door,
  stores: DKR_STORES, storesView: dakarStoresView, hospitals: () => townHospitals('dakar'),
  // (the Plateau, from the Place de l'Indépendance to Sandaga)
  centre: [DKR_PLATEAU.x - DKR.x - 250, DKR_PLATEAU.z - DKR.z, 700, 1700],
  // (just under the land's edge: the shore shows)
  sea: DKR_SEA - 0.15,
};
