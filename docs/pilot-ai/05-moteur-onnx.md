# TENZA PILOT AI — Phase 4 : le modèle dans le jeu (ONNX)

Le jeu sait maintenant charger et faire réfléchir le pilote. **Il ne conduit encore personne** : ni l'autopilote du
joueur (phase 5) ni les PNJ (phase 6) ne s'en servent.

## Le chemin

| Étape | Fichier |
|---|---|
| Écrire le fichier ONNX du pilote retenu et le vérifier | `ai/train/export.py` |
| Le modèle et sa fiche (version, taille, empreinte) | `src/ai/pilot/pilot.onnx`, `pilot.json` |
| Les sièges, la décision commune, les cas de doute | `src/ai/PilotMind.ts` |
| ONNX Runtime dans le navigateur, chargé à la demande | `src/ai/pilotEngine.ts` |
| Les tests | `scripts/test-pilot-onnx.ts` |

Après l'entraînement d'une nouvelle version retenue : `python ai/train/export.py`, puis `npm test`.

## Les règles suivies

- **Une seule session** pour tout le monde. Chacun prend un siège ; toutes les 0,1 s, comme au laboratoire, tous les
  sièges passent ensemble dans le modèle. Jamais deux calculs à la fois : un appareil lent décide moins souvent.
- **Les réglages ne changent jamais** pendant la conduite : le jeu ne fait que lire le modèle.
- **Dans le doute, il se tait** et la conduite habituelle du jeu continue : réponse de plus de 0,35 s, chiffre
  impossible, modèle fait pour une autre observation, fichier différent de celui vérifié, trois pannes de suite.
- **Rien de plus à télécharger pour jouer** : le moteur n'est ni dans le chargement du jeu ni dans l'installation.
  Il arrive seulement quand on s'en sert, puis reste en mémoire d'une version à l'autre.

## Mesures

| Vérification | Résultat |
|---|---|
| Écart avec PyTorch, 3 840 moments de vrais trajets | 0,0000009 au plus |
| Écart avec PyTorch, 20 000 observations au hasard | 0,0000012 au plus |
| Téléchargement du moteur | 2,8 Mo compressé (14,8 Mo sinon), plus 0,17 Mo pour le modèle |
| Chargement, sur la machine de test | 1 s |
| 80 pilotes décidés ensemble, dans le jeu | 0,85 ms en moyenne, 8,7 ms au pire |
| Images par seconde, avec et sans | 19 et 18 à 19 (machine sans carte graphique) |

Mesuré dans Chromium sur la machine de développement, avec le jeu construit comme en ligne. Reste à mesurer sur un
vrai téléphone.

## Avant la phase 5

La version 1 est encore moins sûre que le conducteur écrit à la main (98,2 % contre 99,8 % à l'examen normal, 92,3 %
contre 97,0 % au difficile, et elle heurte parfois quelqu'un). Elle doit d'abord s'améliorer.
