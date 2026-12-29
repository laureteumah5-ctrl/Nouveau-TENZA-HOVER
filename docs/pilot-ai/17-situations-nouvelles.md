# 17. Situations nouvelles : déneigeuse, police pressée

Avant d'entraîner, on mesure ce que la version 5 sait déjà faire. Deux situations de plus au laboratoire (`ai/lab/scenarios.ts`) :

- `plow` : dans la neige, une déneigeuse de 8,4 m sur 3 m devant, plus lente que la route, qui freine parfois ;
- `siren` : une voiture de police pressée arrive de derrière et double par la gauche, une ou deux fois.

## Mesures (version 5, trajets jamais appris)

| Situation | Réussis | À savoir |
|---|---|---|
| Déneigeuse (200) | 199 | distance gardée 93 % du temps |
| Police pressée, route étroite d'une seule voie (250) | 245 | aucune collision ; 5 sorties de voie, contre 1 sans la police |

La déneigeuse n'a donc besoin d'aucun entraînement.

## Céder le passage : une règle, pas une leçon

L'IA suit la voie que l'autopilote lui donne ; se ranger, c'est changer de voie, et c'est l'autopilote qui le fait, avec ses angles morts. `src/ai/giveWay.ts` demande la voie de droite et 75 % de la vitesse choisie quand une voiture de police **qui poursuit un autre joueur** arrive de derrière (110 m), sur la même route, plus vite que nous ; trois secondes après son passage, on reprend la voie du joueur. Cela vaut pour TENZA Pilote et pour l'autopilote habituel. La police qui nous poursuit nous n'est pas concernée.

Essais dans le laboratoire (`policeTrip`, voie de gauche, ville et autoroute, les deux pilotes) : avant, la police restait derrière 16 fois sur 16 ; avec la règle, elle passe 16 fois sur 16, sans choc ni feu grillé, et la planche revient dans sa voie. Vérifié aussi dans le jeu, avec une fausse voiture de police.

## Rester bloquée : deux leçons, sans progrès (29 décembre 2026)

Sur 16 000 trajets neufs, la version 5 en rate 134, dont 99 parce qu'elle reste arrêtée pour rien, le plus souvent à côté de quelqu'un d'immobile. Un « professeur » (`ai/lab/unstick.ts`, `train.py keep --unstick`) montre comment repartir : quand il conduit à sa place, les blocages tombent de 99 à 10.

Deux élèves partis de la version 5 ont suivi 15 minutes de cette leçon. Mesurés sur 4 000 trajets jamais appris, les mêmes pour tous :

| Pilote | Ratés | Dont bloqués |
|---|---|---|
| Version 5 (dans le jeu) | **41** | 31 |
| Élève A | 48 | 36 |
| Élève B | 47 | 37 |

Aucun n'est meilleur : ils n'ont pas été présentés au juge et la version 5 reste dans le jeu. Une première leçon, avec des conseils qui dépendaient du temps d'arrêt (que l'IA ne voit pas), l'avait même fait reculer.
