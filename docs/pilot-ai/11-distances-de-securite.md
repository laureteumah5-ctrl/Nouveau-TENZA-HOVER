# TENZA PILOT AI : les distances de sécurité

Le joueur choisit sa distance de sécurité dans le jeu, de 5 à 60 m (flèches ↑ et ↓). L'autopilote habituel la respectait ;
TENZA Pilote ne la voyait pas. Mesuré avant ce travail sur la version 2 : elle restait à environ 8 à 18 m, même quand on lui
demandait 40 ou 60 m.

## Ce qui est demandé

`src/ai/follow.ts` est la seule règle, partagée par le jeu, le laboratoire et le juge :

- dès 30 km/h : les mètres choisis ;
- en dessous : de moins en moins, jusqu'à 2 à 5 m à l'arrêt ;
- jamais moins d'une demi-seconde d'écart. À 50 km/h, « 5 m » devient donc environ 9 m : plus près, il serait impossible
  de s'arrêter.

Les PNJ roulent avec 10 m. Sans réglage, c'est 20 m, comme dans le jeu.

## Ce que l'IA voit

Quatre nombres de plus, à la fin de son observation : la distance voulue, la distance réelle, l'écart entre les deux, et la
vitesse de celui devant par rapport à la sienne. Les anciens pilotes lisent seulement les 102 premiers nombres : la version 2
roule encore, et un retour en arrière reste possible.

## Les récompenses

| Situation | Récompense par décision |
|---|---|
| À la distance demandée, jusqu'à 30 % de plus | +0,08 |
| 15 % trop près | 0 |
| 30 % trop près | -0,08 |
| Collé | jusqu'à -0,16 |
| Beaucoup plus loin que demandé | rien |

Derrière quelqu'un, la prime de vitesse compte à partir de la vitesse de celui devant : rester derrière ne fait rien perdre.

## L'entraînement

1. **Copier** (`train.py keep`, 4 minutes) : l'IA garde sa propre conduite, sauf qu'elle freine dès qu'elle est plus près que
   demandé.
2. **S'entraîner seule** (`train.py improve`) avec toutes les récompenses, à toutes les distances de 5 à 60 m.

## Les tests

Le juge fait rouler le candidat et le pilote actuel derrière quelqu'un, 100 trajets à chaque distance : 5, 10, 25, 40 et
60 m. La moitié des véhicules suivis freinent brusquement. « Respectée » veut dire : au moins 90 % de la distance demandée.
Les 8 premières secondes derrière quelqu'un ne comptent pas, le temps de reculer.

- Refusé si une des distances est respectée moins souvent qu'avant (plus de 3 points).
- Une distance bien mieux respectée (plus de 10 points) peut suffire à être accepté, si rien d'autre n'est moins bon.

Ces deux règles ont été écrites avant de voir le résultat.

## Premier candidat (23 décembre 2026) : refusé

| Distance demandée | Candidat : respectée | Version 2 : respectée |
|---|---|---|
| 5 m | 98 % | 76 % |
| 10 m | 97 % | 11 % |
| 25 m | 92 % | 1 % |
| 40 m | 87 % | 2 % |
| 60 m | 87 % | 2 % |

Les distances sont bien apprises, mais l'examen difficile est un peu moins bon (98,3 % contre 98,7 %), et les trajets neufs
aussi (99,2 % contre 99,4 %) : quelques sorties de voie dans les virages très serrés, et des arrêts trop longs. **Le jeu garde
donc la version 2.** Avant l'entraînement suivant, une sortie de voie coûte 50 points au lieu de 33, et ne jamais arriver 35
au lieu de 16.

## Les règles du joueur (24 décembre 2026)

Le juge refuse maintenant un pilote dès qu'une de ces règles n'est pas respectée. Elles ont été écrites avant les résultats :

- aucun piéton ni véhicule touché ;
- jamais plus de 5 km/h au-dessus de la limite ;
- chaque distance de sécurité tenue au moins 90 % du temps ;
- la vitesse choisie sur l'autopilote tenue au moins 95 % du temps, jamais plus de 5 km/h au-dessus ;
- au moins 75 % des véhicules lents dépassés, sans toucher personne ;
- pas plus lent que le pilote actuel (95 % de sa vitesse moyenne au moins).

Qui fait quoi : `src/ai/overtake.ts` décide de changer de voie pour dépasser ; le modèle tient le volant ; `src/ai/guard.ts`
ralentit avant un panneau de limite plus basse, près d'un piéton, et garde la planche dans la file au feu.
Sur l'autoroute, l'ancien pilote restait vers 90 km/h quand on demandait 110 ou 130 : quand il se stabilise sous la vitesse
choisie et que la route est libre, `CoPilot.ts` prend la pédale de l'autopilote.

## Les entraînements 4 à 11

| Entraînement | Résultat |
|---|---|
| 4, 5, 6 | refusés : le garde-fou devait freiner trop souvent |
| 7 | refusé : 1 personne touchée sur 6 000 trajets, attend trop loin des STOP |
| 8, 9 | pas jugés : pas assez bons à la répétition |
| 10 | pas jugé : le garde-fou freinait trop souvent à la répétition |
| **11** | **accepté : version 3** |

Le n° 10 part de la moyenne des poids des n° 8 et 9, meilleure que chacun des deux. Le n° 11 part de la même moyenne, avec
une leçon de 7 minutes (`train.py keep --careful`) : freiner juste avant que le garde-fou le fasse, et avancer jusqu'à la
ligne du STOP.

**Correction du juge.** En ville, il comptait aussi les chocs des PNJ que l'IA ne conduit pas. Il compte maintenant ceux
qu'elle conduit, ou conduisait moins de 5 secondes avant, pour les deux pilotes comparés.

## Version 3 contre version 2 (tirage 20261231, jugé une seule fois)

| | Version 3 | Version 2 |
|---|---|---|
| 6 000 trajets neufs réussis | 99,6 % | 99,3 % |
| Examen difficile | 98,8 % | 98,7 % |
| Piétons ou véhicules touchés, tous les tests | 0 | 0 |
| Temps au-dessus de la limite | 0,1 % | 13,2 % |
| Distance de 5 / 10 / 25 / 40 / 60 m tenue | 98 / 97 / 93 / 92 / 95 % | 75 / 17 / 4 / 3 / 5 % |
| Piéton immobile contourné | 92,5 % | 8,5 % |
| Vitesse choisie tenue | 99,8 % | 100 % |
| Véhicules lents dépassés, sur 2 | 1,83 | 1,83 |
| Trajets avec l'autopilote en ville | 98,0 % | 98,5 % |

Les deux versions ont été jugées avec le nouveau garde-fou et les nouveaux dépassements. Reste moins bon : 1 trajet de moins
sur 200 avec l'autopilote en ville, et 7 % des piétons immobiles pas contournés (l'IA attend). Pas mesuré sur un vrai téléphone.
