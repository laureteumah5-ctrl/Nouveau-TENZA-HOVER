# TENZA PILOT AI : rouler droit, avec courage

Demandé par le joueur : la version 3 se dandinait beaucoup, elle était lente et moins courageuse que l'autopilote habituel.

## Mesuré avant ce travail (ville, avec l'autopilote)

| | Autopilote seul | Version 3, jeu 2.50 | Version 3, nouveau mélange |
|---|---|---|---|
| Va-et-vient de côté, en ligne droite | 0,021 m/s | 0,122 m/s | 0,041 m/s |
| Changements de côté par minute | 9 | 76 | 26 |
| Temps du trajet, par rapport à l'autopilote | 1 | – | 0,91 à 0,96 |

Dernière colonne : 80 trajets neufs, tous réussis, avec le même retard de réponse que dans le jeu. « – » : pas mesuré de la même façon.

## Ce qui a changé dans le jeu (`src/ai/CoPilot.ts`, `src/ai/calm.ts`)

- **Volant** : route libre, l'IA suit surtout la ligne de l'autopilote (95 %), et le volant est adouci. Dès qu'il faut
  éviter quelqu'un, elle reprend toute la main.
- **Gaz** : route libre, elle ne roule jamais moins vite que l'autopilote seul, et ne passe plus sans arrêt du gaz au frein.
- **Face à face** avec un piéton qui attend aussi : après 6 secondes elle avance doucement, le garde-fou surveille.
- Les PNJ gardent leurs propres règles pour les attentes.

Donc, sur une route vide, rouler droit vient surtout de ce mélange, pas du modèle seul.

## Le garde-fou (`src/ai/guard.ts`)

Trois accidents, trouvés sur environ 18 000 trajets d'essai du laboratoire, ont montré trois trous. Tous corrigés :

- en sortie de virage serré, la courbe de la planche allait vers un piéton qui marche à côté (deux cas) ;
- une voiture à 72 km/h arrivait en diagonale, un peu de l'arrière.

## La règle du juge (`ai/learn/verdict.ts`)

Écrite avant tout résultat :

- avec l'autopilote en ville : pas plus de 1 % plus lent que l'autopilote seul ;
- pas plus de 0,1 m/s de va-et-vient en ligne droite avec l'autopilote ;
- sur les trajets neufs : pas plus de va-et-vient que le pilote actuel (5 % de marge) ;
- 20 % de va-et-vient en moins compte comme un vrai progrès.

**Un pilote refusé parce qu'il zigzague est entraîné encore 15 minutes puis rejugé**, deux fois au plus
(`ai/train/nightly.py --again 2`). Zéro piéton et zéro véhicule touché reste la première règle.

## Caméras et capteurs

`src/ai/sensors.ts` range ce que l'IA reçoit déjà, capteur par capteur : 4 caméras (90° chacune, 70 m) et 16 capteurs de
distance. Rien de neuf n'entre dans le modèle. Le panneau « Ce que l'IA voit » et les petites caméras de la planche
montrent ces mêmes données : voir `06-pilote-joueur.md`.

## Les entraînements : aucun nouveau pilote accepté

| Essai | Résultat |
|---|---|
| Leçon « rouler droit » (imitation) | abandonnée : 98,3 % de trajets réussis au lieu de 99,7 %, presque pas plus droit |
| n° 12 (deux entraînements de 14 minutes, moyennés) | jugé une fois, tirage 20270101 : **refusé**, 1 véhicule touché |
| n° 13 (deux de 12 minutes, garde-fou corrigé) | pas jugé : 61 trajets ratés sur 12 000, contre 66 pour la version 3 ; trop peu pour être un progrès |

**Le jeu garde donc la version 3**, avec le nouveau mélange et le garde-fou corrigé.

Il reste des chocs impossibles à éviter dans le laboratoire : une voiture qui roule à côté, à 15 m, et tourne d'un coup à
angle droit à 63 km/h devant nous. Le garde-fou freine à fond, c'est trop court. 1 sur 12 000 trajets avec le n° 13,
2 avec la version 3. La règle du juge reste zéro. Pas mesuré sur un vrai téléphone.
