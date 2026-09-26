# TENZA HOVER — Audit du projet d'origine (ZIP)

Audit réalisé avant toute modification, sur le contenu exact du ZIP
(commit `Import du projet d'origine`). ~25 600 lignes de TypeScript/TSX.

## 1. Vue d'ensemble

| Élément | État |
|---|---|
| `npm run lint` (`tsc --noEmit`) | ✅ passe |
| `npm run build` | ✅ passe (bundle unique 1,87 Mo) |
| Runtime (Chromium headless, rendu logiciel) | ⚠️ ~0,1 image/s, 5 fenêtres empilées au démarrage |
| Serveur `server.ts` | Express + Vite middleware, route `/api/health` uniquement |
| Gemini / WebSocket | ❌ non utilisés par le jeu (`test-live.js`, `test-ws.cjs` = scripts de test orphelins, pas de route `/live`) |

## 2. Carte des systèmes

### Moteur 3D — `src/game/Game3D.tsx` (5 081 lignes, un seul `useEffect`)
Scène, caméra, renderer, éclairage, stations, autoroute, NPC, trafic, joueur,
contrôles, physique, collisions, autopilote, batterie, économie, audio :
**tout est dans une seule fermeture**.

- Boucle `requestAnimationFrame` relancée dans `animate()` mais seul le premier
  id est annulé au démontage → **la boucle ne s'arrête jamais** (fuite, double
  boucle en `StrictMode`).
- `setGameState` appelé à ~16 Hz avec l'état complet → tout `App` + HUD
  (2 000 lignes) re-rendu 16 fois/s. De nombreux `setGameState` supplémentaires
  **à chaque image** (éjection d'urgence, alertes autopilote, chutes aléatoires).
- Filtre CSS (`filter:`) appliqué au canvas WebGL plein écran → coût de
  composition important.

### Ville — `src/game/nycCityBuilder.ts`
- Grille 1 200 × 1 200 m, îlots de 60 m, routes de 24 m, 4 archétypes de
  bâtiments (Art déco, tour de verre, bureaux + château d'eau, brownstone),
  parcs, taxis garés, bouches de métro, vapeur.
- **~30 000 meshes individuels** : chaque tiret de marquage (~10 000) et chaque
  bande de passage piéton (~19 000) est un `Mesh` avec sa propre géométrie.
- Aucune instanciation, aucun LOD, pas de sol entre la ville (±600 m) et
  l'autoroute (±626 m) : vide noir visible.

### Autoroute périphérique (dans Game3D)
- Boucle carrée R = 640 m, 4 virages R = 80 m, 4 bretelles, glissières,
  terre-plein central, portiques, lampadaires. Géométries recréées par segment.
- Collisions codées à la main par tronçon (glissières, terre-plein, virages).

### Éclairage — `src/utils/lightingManager.ts`
- 544 lampadaires, chacun avec **ses propres matériaux** et une `PointLight`.
  Seules 4 sont visibles de nuit (bonne idée à conserver).
- En plus : 20 orbes, 17 stations, taxis, waypoint, LED du board ont chacun une
  `PointLight` → **~45 lumières dynamiques permanentes**, chaque fragment de
  chaque `MeshStandardMaterial` les évalue. Principal goulot GPU.

### Joueur / hoverboard
- Mesh détaillé (deck, LED 360°, turbines, tuyères, halo, ailes « Ultimate »,
  accessoires 3D, bouclier), personnage techwear avec posture dynamique.
- Traînée de particules + double ruban lumineux (bons, à conserver).
- **Physique** : `pos += dir * speed`, hauteur constante (`posY = 0.4`),
  aucun raycast, aucune suspension, pas d'inertie latérale.
- **Contrôles** : une fois monté, le board se pilote **uniquement à la souris**
  (clic G/D = pression des pieds, molette = levier de gaz, clics molette =
  préréglages 0 / 100 / −50 %). W/A/S/D ne fonctionnent qu'à pied.
- Conflits de touches : `P` = pause (App) **et** autopilote (Game3D) ;
  `Échap` = pause (App) **et** DevHub (Game3D) ; `G` capturé deux fois.
- Chute : `isRagdoll` = personnage tourné de 90°. Chute aléatoire par image si
  santé < 40 %. Mode gyro OFF : chute si aucun clic au-dessus de 8 km/h.

### Collisions
- Boîtes des bâtiments, cercles des arbres/poteaux, voitures (rebond + klaxon).
- Dégâts calculés sur la **vitesse totale** (frôler un mur à 100 km/h = crash).
- Pas de sous-pas : tunneling possible à haute vitesse (jusqu'à 500 km/h).

### NPC — `src/data/npcs.ts`
- `NPCS_LIST = []` : **le système NPC est vide**. Le code (balises, « E pour
  parler », dialogues horaires dans `npcDialogueMapper.ts` pour kaelen, nova,
  lyra, sora, riku) existe mais aucun NPC n'apparaît.

### Trafic
- 18–20 voitures (taxi, police, berline, SUV, van) sur la grille urbaine,
  virages aléatoires aux intersections, file d'attente simple, klaxon spatialisé.
- Chaque voiture crée ~10 matériaux ; taxis avec `PointLight` ; aucune
  circulation sur l'autoroute ; ajout/suppression de lumières = recompilation
  des shaders.

### Hoverboards — `src/types.ts`
14 modèles (Tenza Début → Apex Hyperion 100K) avec prix, vitesse, autonomie,
LED, hauteur, poids, badge, technologie, ACC, phares, indestructible, ultimate,
exemption d'assurance, multiplicateur de saut. **Tous conservés.**
Incohérences : description du Celestial (« 160 km ») ≠ données (630 km).

### Statistiques effectives — `src/utils/stats.ts`
- Motifs (`plasma_4d` +200 km/h pour 500 $) et effets de propulsion
  (`cosmic_tachyon` +150 km/h) donnent des **bonus plats énormes** :
  un Tenza Début (10 km/h) + motifs = 360 km/h → progression détruite.
- Accessoires : bonus plats sans rapport avec leur texte (`statBonus`).
- Usure batterie calculée sur l'odomètre **total** (tous boards confondus).

### Économie
- Gain par 100 m : 0 $ sous 20 km/h (les 3 premiers boards ne gagnent rien),
  100 $/100 m dès que l'Overdrive est actif (exploitable avec n'importe quel
  board).
- Changer de board **recharge gratuitement la batterie**.
- Revente des boards Ultimate = remboursement + 50 $/km → **argent infini**.
- Revente du board équipé possible → `equippedHoverboardId` invalide.

### Batterie / recharge
- Recharge en station calculée **deux fois** quand le terminal est ouvert
  (intervalle du modal + boucle du jeu) → double facturation.
- `equippedChargerId` / `chargeTimeMinutes` **jamais utilisés** : les chargeurs
  achetés n'ont aucun effet.

### Améliorations — `UPGRADE_MODELS`
- Châssis renforcé ✅ appliqué, Gyro anti-décrochage ✅, Nano-kit ✅ (prix),
  **Suralimentation double-molette ❌ aucun effet**.

### Défis
- Progression recalculée à l'affichage à partir de valeurs **instantanées** :
  les défis de vitesse / overdrive ne sont validés que si l'on réclame
  pendant qu'on roule à cette vitesse. « 2 km sans chute » utilise la distance
  de session (jamais remise à zéro lors d'une chute).
- Anti double récompense ✅ (`claimedChallengeIds`).

### Autopilote
- Modules basic / advanced / pro par board, ville (≤ 50 km/h, voie de droite,
  virages en file C/Z) et autoroute (boucle, bretelles, itinéraire GPS).
- Virages exécutés par **téléportation** au centre de l'intersection.
- ACC ne détecte que les bâtiments (pas les voitures).

### Navigation — `src/utils/navigation.ts`
Génération d'itinéraire grille + autoroute + bretelles : correcte, conservée.
Mini-carte et grande carte : coordonnées **décalées** (grille dessinée sur
±540 m au lieu de ±600 m, pas de 54 m au lieu de 60 m) et quartiers fictifs
(« STADIUM », « NEO-TOKYO », rivière) absents du monde 3D.
Double-clic sur la mini-carte = **téléportation gratuite** (la grande carte
facture 50 $).

### Assurance — `src/utils/subscriptions.ts`
- 3 formules (Eco Basic, Confort Pro, Elite Ultra), taxe 18,56 %, remises,
  historique, préavis, résiliation, facturation hors-ligne, exemption Hyperion.
- **La facturation « toutes les 2 h de jeu » n'est jamais déclenchée** :
  `processSubscriptionPlayTimeTick` n'est appelé que via le changement de jour
  (+60 s de jeu par jour virtuel = 120 jours virtuels ≈ 40 h réelles).
- `App.tsx` lit `plan.periodDays` qui n'existe pas → `NaN`.

### Sauvegarde / comptes
- Clé `TENZA_HOVER_SAVE_V1_<USERNAME>` ✅ + copie dans la base des comptes.
- **Champs non sauvegardés** : personnalisations par board, déblocages par
  board, dépenses de personnalisation, défis dynamiques, assurance (historique,
  échéances), batterie, langue, paramètres, position…
- Aucune version de sauvegarde ni migration ; heuristique étrange
  (`ownedBoards.length >= 12 && money <= 250` → réinitialise les boards).
- Comptes : mots de passe **en clair** dans `localStorage`, mot de passe vide
  accepté à la connexion, mot de passe par défaut `123456`, faux boutons OAuth,
  fausses sessions/IP, faux 2FA. Le mode « invité » crée un compte
  `Pilote_XXX` au lieu d'utiliser la sauvegarde `GUEST`.
- Un nouveau compte hérite de la progression de la session en cours.

### Audio — `src/utils/audio.ts`, `hoverboardAudioPlayer.ts`
- Synthèse Web Audio complète (moteur par board, pas, recharge, chute, collecte,
  achats, klaxon spatial, pluie/vent, bips batterie) ✅ conservée.
- Profils moteur définis jusqu'au board 11 : les boards 12/13 sonnent comme le
  Tenza Début.
- Lecteur musical : 9 pistes de 30 s synthétisées **au chargement du module**
  (~6 M d'évaluations `Math.sin`, blocage du thread principal au démarrage).

### Interface
- HUD de 2 000 lignes très chargé (météo animée CSS, nombreux panneaux).
- Au lancement : intro + avis PC + connexion + tutoriel (forcé **à chaque
  chargement**) + bonus quotidien, tous en même temps.
- Tutoriel : active le micro (reconnaissance vocale) à l'ouverture.
- i18n (fr/en/es/de/ja, ~180 clés) mais la majorité des textes est en dur.

### Code mort / expérimental
- `src/data.ts` : scripts C# Unity et shaders (documentation du DevHub).
- `test-live.js`, `test-ws.cjs`, dépendances `@google/genai`, `ws` : inutilisés.
- `DataOptimizerModal` / `dataOptimizer.ts` : analyseur de `localStorage`
  (fonctionnel, conservé comme outil).

## 3. Ce qui est conservé tel quel ou presque
Données des 14 hoverboards, accessoires, chargeurs, améliorations, défis ;
plans d'assurance et logique de taxe ; navigation/itinéraires ; moteur audio ;
lecteur musical ; i18n ; boutique, station-service, terminal de recharge,
assurance, DataOptimizer, DevHub, graphique d'odomètre (logique conservée,
bugs corrigés).

## 4. Ce qui est reconstruit
Moteur 3D (découpé en modules), physique du hoverboard, collisions, caméra,
contrôles, ville (instanciation/fusion), autoroute, NPC, trafic, éclairage,
météo, jour/nuit, système de sauvegarde versionné, HUD, cartes, flux de
démarrage.

## 5. Correspondance ancien → nouveau code

| Original | Remplacé par |
|---|---|
| `src/game/Game3D.tsx` (5 081 lignes) | `src/game/engine/*` (GameEngine, physique, caméra, entrées, trafic, piétons, autopilote…) + `Game3D.tsx` (pont React) |
| `src/game/nycCityBuilder.ts` | `src/game/world/CityBuilder.ts`, `HighwayBuilder.ts`, `StationBuilder.ts`, `textures.ts` |
| `src/utils/lightingManager.ts` (1 PointLight par lampadaire, supprimé) | lampadaires instanciés (`CityBuilder`) + pool fixe de lumières dynamiques et éclairage nocturne (`engine/Environment.ts`) |
| Données dans `src/types.ts` | `src/data/*` (réexportées par `types.ts`) |
| Sauvegarde / comptes dans `App.tsx` | `src/systems/SaveSystem.ts`, `AccountSystem.ts` |
| Règles éparpillées dans les composants | `src/systems/GameRules.ts` (pur, testé par `npm test`) |
| `components/Minimap.tsx` | `components/hud/Minimap.tsx` + `components/map/mapRenderer.ts` (partagé avec la grande carte) |
