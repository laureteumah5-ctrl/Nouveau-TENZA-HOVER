# TENZA PILOT AI — Phase 2 : TENZA AI TRAINING LAB

Le laboratoire est un simulateur séparé du jeu. Il n’est pas dans la version publiée. **L’IA y apprend** : le premier
modèle est décrit dans `03-premier-modele.md`.

## Le lancer

```
npm run lab                          # vue 3D dans le navigateur (développement seulement)
npm run lab:build                    # prépare le programme utilisé par Python
python ai/train/tenza_lab.py         # vitesse du laboratoire et notes du conducteur de référence
```

Python : `pip install -r ai/train/requirements.txt` (version processeur de PyTorch).

## Ce qu'il contient

| Fichier | Rôle |
|---|---|
| `ai/lab/scenarios.ts` | les 12 sortes de trajets, tirés d'un numéro : même numéro, même trajet |
| `ai/lab/LabEnv.ts` | un pilote sur un trajet : physique, circulation, feux, récompense, fin |
| `ai/lab/reward.ts` | tous les réglages de la récompense |
| `ai/lab/reference.ts` | conducteur écrit à la main : prouve que les trajets sont faisables, note à battre |
| `ai/lab/board.ts` | les vraies planches du jeu, en ECO, STANDARD et SPORT, sur sol sec, mouillé ou enneigé |
| `ai/lab/worker.ts`, `ai/train/tenza_lab.py` | des centaines de pilotes à la fois, reliés à Python |
| `ai/lab/viewer.html` | la vue 3D |
| `src/ai/observation.ts`, `src/ai/track.ts` | ce que voit le pilote : code commun au laboratoire et au futur jeu |
| `src/game/engine/boardParams.ts` | réglages d'une planche, sortis de `GameEngine.ts` sans changement de formule |

## Les 12 scénarios

Ligne droite, courbes, virages serrés, circuit complexe, obstacles, feux et STOP, circulation, piétons, imprévus
(freinage brusque, piéton qui surgit), pluie et neige, pentes du Mont Givré, vraies rues de la ville avec leurs feux.
Chaque trajet a une difficulté de 0 à 1 pour apprendre progressivement.

## Ce que le pilote voit et fait

- **106 nombres** (102 jusqu'à la version 2 du pilote ; les 4 de plus sont la distance de sécurité, voir
  `11-distances-de-securite.md`) : état de la planche, écart à la ligne, tracé et vitesse permise sur 8 points devant, prochain arrêt,
  arrivée, 16 distances d'obstacles, 5 véhicules ou personnes les plus proches.
- **2 réponses**, 10 fois par seconde : gaz ou frein, et direction. Pas de saut ni de marche arrière : ces manœuvres
  resteront à l'autopilote actuel.

## Vérifications (`scripts/test-pilot-lab.ts`, dans `npm test`)

| Vérification | Résultat du 23 décembre 2026 |
|---|---|
| Deux trajets enregistrés dans le vrai jeu, refaits dans le laboratoire | écart de 0,2 mm sur 15 m et de 5 mm sur 126 m |
| Vitesse | 48 000 à 64 000 décisions par seconde sur 4 cœurs, soit plus d'une heure de conduite simulée par seconde |
| Conducteur de référence, 720 trajets | 99,9 % de réussite (1 choc) |
| Actions au hasard, mêmes 720 trajets | 0 % |

## Limites

- Les voitures et les piétons du laboratoire sont simplifiés. Le vrai trafic et les vrais PNJ serviront aux essais des
  phases 5 et 6.
- Le conducteur de référence réussit presque tout. Le modèle devra donc surtout prouver qu'il fait aussi bien ici, puis
  dans le vrai jeu. Il faudra sans doute des trajets plus difficiles pour départager les versions.
- Les deux trajets comparés ont été faits par temps clair, en ville. La pluie, la neige et les pentes utilisent les
  mêmes formules que le jeu, mais n'ont pas été comparées à un enregistrement.
- Les trajets portant un numéro inférieur à un million sont réservés aux examens et ne servent jamais à l'entraînement.
