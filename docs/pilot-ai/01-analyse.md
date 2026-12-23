# TENZA PILOT AI — Phase 1 : analyse

Analyse du dépôt `laureteumah5-ctrl/Nouveau-TENZA-HOVER`, version 2.37, le 23 décembre 2026.
Aucun système du jeu n'a été remplacé. Les chiffres marqués « mesuré » viennent d'essais faits ce jour-là dans la
session cloud (4 cœurs, 15 Go de mémoire, pas de carte graphique) ; les autres sont des estimations.

## 1. Architecture actuelle

| Couche | Où | Rôle |
|---|---|---|
| Interface | `src/App.tsx`, `src/components/` | React 19 : menus, téléphone, HUD, sauvegardes |
| Moteur 3D | `src/game/engine/GameEngine.ts` | boucle de jeu, une image = commandes → physique → PNJ → trafic → rendu (Three.js) |
| Monde | `src/data/`, `src/game/world/` | routes, limites de vitesse, feux, bâtiments ; hauteur du sol `getGroundHeight` |
| Collisions | `CollisionSystem.ts` | boîtes, cercles, segments dans une grille ; lancer de rayons `raycast` |
| Itinéraires | `RoutePlanner.ts` (1 749 lignes) | trajet voie par voie jusqu'à une destination |
| Autopilote | `AutopilotSystem.ts` (1 597 lignes) | règles écrites à la main |
| PNJ | `PedestrianSystem.ts`, `NpcBrain.ts`, `MountainRiders.ts` | passants, vélos, hoverboards |
| Trafic | `TrafficSystem.ts` | voitures |
| Serveur | `server.ts`, `server/` | Express : comptes, multijoueur, page admin ; hébergé sur Render (gratuit) |

## 2. Physique des hoverboards

`HoverboardPhysics.stepMounted(dt, commande, planche)` :

- **Commande** (ce que le modèle devra produire) : `throttle` −1…1, `brake` 0…1, `steer` −1…1, `jump`.
- **Planche** : vitesse maximale, accélération, freinage, direction, adhérence, hauteur, équilibre, usure.
- **Calculs** : sustentation par ressort sur 5 points du sol, poussée selon la vitesse, pentes, dérapage latéral
  (pluie et neige réduisent l'adhérence), inertie de rotation, sauts, chocs, équilibre avec chute au-delà d'un seuil.
- Elle ne dépend ni du navigateur ni de l'affichage : **elle tourne telle quelle hors du jeu**.
  Mesuré : environ 430 000 pas de 50 ms par seconde et par cœur.

Conséquence : le laboratoire peut utiliser la vraie physique du jeu, sans copie approximative.

## 3. Système actuel

**Autopilote du joueur.** Trois étages dans un même fichier : le trajet (`RoutePlanner`), les décisions (feux, STOP,
priorités, distance avec le véhicule devant), puis les pédales et la direction. Il passe par la même physique que le
joueur. Ce sont des règles, pas une IA entraînée.

**PNJ en hoverboard.** Ils n'utilisent **pas** la physique : ils avancent sur une ligne (`s += vitesse × temps`) et leur
vitesse vient de règles (`riderTarget`). Ils choisissent déjà leurs destinations (`NpcBrain`), respectent les feux,
rechargent, se lavent. Trois systèmes différents : ville et autoroute, Mont Givré et Cèdres, trafic.

**Écart principal** : pour partager un modèle, les PNJ proches devront rouler avec la vraie physique.

## 4. Modifications nécessaires

### Principe

```
destination → RoutePlanner (GPS, conservé) → OBSERVATION → modèle ONNX → commande → HoverboardPhysics
                                                  ↑                          ↓
                                       capteurs, feux, limites       garde de sécurité → ancien autopilote en secours
```

Le GPS reste : il donne la route. Le modèle apprend à **conduire** : tourner, accélérer, freiner, éviter, garder
l'équilibre, s'arrêter, réagir.

- **Observation** (environ 64 nombres, vus depuis la planche) : points du trajet devant, vitesse, limite, feu ou STOP
  à venir, 16 distances d'obstacles, véhicules et personnes les plus proches, adhérence, équilibre, planche.
- **Modèle** : petit réseau (environ 25 000 paramètres, 100 Ko). La même décision sert au joueur et aux PNJ.
- **Une seule session ONNX** : tous les pilotes sont calculés ensemble, 10 à 20 fois par seconde.

### Fichiers à créer

| Élément demandé | Emplacement prévu |
|---|---|
| TENZA PILOT AI (jeu) | `src/ai/` : observation, session ONNX partagée, garde de sécurité |
| TENZA AI TRAINING LAB | `ai/lab/` : circuits, obstacles, ville, circulation, surfaces ; vraie physique du jeu |
| Apprentissage PyTorch | `ai/train/` : imitation, puis renforcement (PPO), difficulté progressive |
| TENZA SELF LEARNING ENGINE | `ai/learn/` : tri des expériences, mémoire, nouvelle session |
| TENZA AI BRAIN | `ai/brain/` : registre des versions, notes, retour en arrière |
| Évaluation | `ai/eval/` : mêmes scénarios pour l'ancien et le nouveau modèle, et pour l'autopilote actuel |
| TENZA AI CONTROL CENTER | page réservée au développeur, à côté de `/admin` |

### Fichiers à modifier (petits points d'accroche, derrière un interrupteur)

- `GameEngine.ts` : choisir le modèle ou l'autopilote actuel (l'appel à `autopilot.update`).
- `PedestrianSystem.ts`, puis `MountainRiders.ts` : physique et modèle pour les PNJ proches ; au loin, l'ancien système.
- `data/hoverboards.ts` et l'atelier : accès au TENZA Pilot selon l'assurance.
- Paramètres : accord du joueur pour la collecte, désactivé au départ.
- Serveur : réception des expériences anonymes, avec une limite de taille.

### Récompenses prévues

Gains : progression sur le trajet, arrivée, vitesse adaptée, douceur. Pertes : collision, sortie de voie, chute, feu
grillé, à-coups, distance trop courte. Une récompense mal réglée donne une mauvaise conduite : elles seront ajustées et
chaque réglage sera noté.

### Accès au TENZA Pilot

Demandé : réservé à l'assurance Pro. Dans le jeu, deux choses portent ce mot : l'assurance **Confort Pro** (autopilote
« Advanced ») et le module d'autopilote **Pro**, fourni par l'assurance **Elite Ultra**. À trancher avant la phase 5.
Les PNJ utilisent le même modèle sans assurance ; les autres joueurs gardent leur autopilote actuel.

## 5. Ressources pour l'entraînement

| Besoin | État |
|---|---|
| PyTorch | installé et essayé ici (2.15, processeur). Mesuré : 870 000 exemples entraînés par seconde sur un réseau de 25 000 paramètres |
| Simulation | mesuré : 46 000 observations de 16 rayons par seconde et par cœur : c'est la partie la plus lente |
| Premier modèle | estimation : quelques millions à dizaines de millions d'essais, de quelques minutes à quelques heures sur ce processeur |
| Carte graphique | pas nécessaire pour un réseau de cette taille |
| ONNX Runtime Web | licence MIT. Mesuré dans Chromium : 80 pilotes en 0,2 ms ; démarrage 0,24 s en local |
| Poids à télécharger | 14,8 Mo, soit 3,8 Mo compressés, en plus du modèle (0,1 Mo) ; chargé seulement quand il sert |

**Limites à connaître**

1. Cette session cloud est temporaire : elle convient aux entraînements lancés ensemble, pas à un entraînement permanent.
2. Le serveur Render gratuit s'endort et n'a pas de disque durable : il ne peut pas entraîner le modèle.
3. Pour l'amélioration continue, la voie prévue est **GitHub Actions** (planifié, par exemple chaque nuit). Il produirait
   un modèle candidat et son rapport ; une fusion serait nécessaire pour le publier.
4. Les expériences des joueurs demandent la base de données des comptes (`DATABASE_URL` sur Render) et leur accord.
5. Les conduites des joueurs ne servent d'exemple que si elles sont bonnes : sans choc ni chute, dans la voie, à une
   vitesse raisonnable. Les erreurs servent à créer des situations d'entraînement, pas à être imitées.
6. Le modèle ne sera pas forcément meilleur que l'autopilote actuel dès la première version. Tant que les essais ne le
   montrent pas, l'autopilote actuel reste en place.

## 6. Phases et conditions de passage

| Phase | Contenu | On passe à la suite si… |
|---|---|---|
| 1 | Analyse | ce document est validé |
| 2 | Laboratoire | la physique du laboratoire donne les mêmes résultats que le jeu |
| 3 | Premier modèle | réussite mesurée sur des circuits jamais vus à l'entraînement |
| 4 | ONNX dans le jeu | mêmes sorties que PyTorch, images par seconde inchangées |
| 5 | Autopilote du joueur | au moins aussi sûr que l'autopilote actuel sur les mêmes trajets |
| 6 | PNJ | pas plus d'accidents ni de blocages qu'aujourd'hui |
| 7 | Expériences | accord du joueur, données anonymes, taille limitée |
| 8 | Amélioration continue | un candidat moins bon est refusé, retour en arrière essayé |
| 9 | Tableau de bord | chiffres lus dans les vrais rapports, jamais écrits à la main |
