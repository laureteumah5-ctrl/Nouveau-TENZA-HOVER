# TENZA PILOT AI — phase 6 : les PNJ en hoverboard

Les PNJ en hoverboard les plus proches du joueur roulent avec la vraie physique du jeu et le même modèle entraîné
(version 2) que TENZA Pilote. Aucune assurance n'entre en jeu pour eux : elle ne concerne que la planche du joueur.

## Qui fait quoi

| | Qui | Où |
|---|---|---|
| Aller où, à quelle vitesse au plus, s'arrêter où (feux, piétons, files, lavages, bornes) | les règles des PNJ, comme avant | `PedestrianSystem.ts` |
| Volant et pédales des PNJ proches | le modèle, une seule session ONNX pour tout le monde | `NpcPilots.ts`, `src/ai/CoPilot.ts` |
| Freiner si quelque chose arrive trop vite | le même garde-fou que pour le joueur | `src/ai/guard.ts` |
| PNJ loin, à pied, au lavage, à la borne, en chute, sur l'autoroute, coincé plus de 3 s | l'ancien système | `PedestrianSystem.ts` |

Un PNJ prend une place à moins de 75 m du joueur et la rend au-delà de 95 m. Nombre à la fois : 0 en qualité mobile et
légère (rien n'est téléchargé pour eux), 4 en standard, 6 en haute et ultra. Personne ne prend de place quand le jeu
tourne lentement ou quand l'appareil demande d'économiser les données.

Dans une voie étroite, la direction simple reprend peu à peu la main quand le PNJ s'écarte de sa ligne (tout à 55 cm) :
les deux moitiés de la voie des planches se croisent à 1,25 m.

## La condition : ne toucher aucun véhicule

Le modèle n'a pas été ré-entraîné. Les trois véhicules « touchés » de la phase 5 étaient des voitures du laboratoire qui
fonçaient dans la planche : elles ne regardaient pas devant elles, alors que celles du jeu freinent. Ce qui a changé :

- **laboratoire** : les conducteurs freinent pour la planche avec la règle des voitures du jeu, et les piétons ralentissent
  quand quelqu'un est juste devant eux. L'examen est donc devenu plus fidèle au jeu, et aussi plus facile sur ce point :
  ses résultats ne se comparent pas directement à ceux de la phase 5 ;
- **garde-fou** (jeu compris) : il voit les véhicules qui coupent la route, compte la vitesse de ceux qui arrivent en
  face, mesure la distance au plus court dans les virages serrés et ne repart pas sur la ligne d'un feu ;
- **règles des PNJ** : celui qui veut tourner à gauche n'attend plus sans fin un joueur arrêté au milieu de la rue ;
- **fin de route** : une route longue d'un nombre entier de mètres n'avait plus de direction à son dernier point, et la
  planche s'y arrêtait net.

## Mesures (23 décembre 2026, version 2 avec le garde-fou)

| Test | Trajets | Réussis | Véhicules touchés | Personnes touchées |
|---|---|---|---|---|
| Les deux examens, à 10 images/s | 1 800 | 1 786 | **0** | 0 |
| Les deux examens, à 60 images/s | 1 800 | 1 785 | **0** | 0 |
| Trajets jamais vus (`ai/lab/exam.ts`) | 12 000 | 11 877 | **0** | 0 |
| Avec l'autopilote du jeu, en ville (`ai/lab/compare.ts`) | 400 | 395 | **0** | 0 |
| Autoroute, Érables, Cèdres (`ai/lab/compare2.ts`) | 24 | 23 | **0** | 0 |

Trajets non réussis des 12 000 : 64 sorties de la ligne, 40 trop longs, 9 obstacles touchés, 10 arrivés avec un feu grillé.

**Les PNJ en ville avec la circulation** (`ai/lab/npcTown.ts`, 32 tirages de 3 minutes, les mêmes avec et sans l'IA ;
seuls les PNJ en hoverboard à moins de 75 m sont comptés ; les réponses du modèle arrivent 0,1 s en retard, comme dans
un jeu chargé) :

| | Règles seules | Avec l'IA |
|---|---|---|
| Minutes de planche | 326 | 350 |
| **Véhicules touchés** | 11 | **0** |
| Objets touchés | 0 | 0 |
| Autres PNJ touchés | 6 | 2 |
| Feux grillés | 5 sur 935 | 6 sur 919, aucun par un PNJ que l'IA conduisait |
| Arrêts de plus de 5 s sans raison | 0 s | 0,9 s |
| Vitesse moyenne | 2,8 m/s | 2,6 m/s |
| Écart moyen à la ligne | 6 cm | 16 cm (1,03 m au pire) |
| Calcul des PNJ par image (ordinateur de test) | 2,2 ms | 2,6 ms |

Un premier passage avait montré un véhicule touché : l'IA prenait la place en plein virage, juste devant une voiture.
Elle ne commence plus dans un virage, à moins de 9 m d'un véhicule ou trop vite pour l'arrêt qui vient, et le garde-fou
veille aussi pendant que la direction simple conduit.

**Dans le vrai jeu** (navigateur de test, trois essais de moins d'une minute, 2 à 3 PNJ pilotés) : 0 véhicule, 0 objet et
0 personne touchés par eux. En ligne, c'est le jeu qui héberge les PNJ qui les pilote ; les autres les voient bouger.

`scripts/test-pilot-npc.ts` refait une partie de ces mesures à chaque `npm test`.

## Limites

- Zéro choc sur ces tests ne veut pas dire zéro choc pour toujours : c'est ce qui a été mesuré, pas une garantie.
- Les PNJ se cognent encore parfois entre eux, comme avant.
- Le modèle conduit les PNJ de la ville seulement : les planches de la montagne (`MountainRiders.ts`), les autoroutes
  et les bretelles gardent l'ancien système.
- Leur planche roule comme sur route sèche, même sous la pluie ou la neige.
- Le conducteur de référence (règles du laboratoire) n'a pas été mesuré à nouveau avec les conducteurs corrigés.
- Pas encore mesuré sur un vrai téléphone.
