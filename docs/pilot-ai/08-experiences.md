# TENZA PILOT AI — phase 7 : les expériences des joueurs

Le jeu peut maintenant garder quelques secondes de conduite pour les prochains entraînements, **seulement si le joueur a
dit oui**. Aucun modèle n'a été ré-entraîné ni remplacé dans cette phase : la version 2 conduit toujours.

## L'accord

Pause › Paramètres › Interface › « Aider TENZA Pilote à apprendre ». Désactivé au départ, pour tout le monde.

- Sans accord : rien n'est enregistré, rien n'est envoyé.
- Accord retiré : ce qui attendait est effacé aussitôt, un envoi en cours est abandonné.
- Rien n'est gardé quand un autre joueur est à moins de 190 m : on ne lui a rien demandé.
- Rien non plus quand l'appareil économise les données, ou quand le serveur n'a pas de base de données.

## La leçon (2.49) : le joueur donne lui-même ses conduites

App TENZA › Moi › « Apprendre à l'IA ». Indépendant de l'accord ci-dessus.

1. Le joueur commence une leçon et conduit lui-même en ville, 5 minutes ou 24 moments au plus. Une carte à l'écran dit que
   l'IA regarde, et combien de bons moments elle a gardés.
2. À la fin, il voit ce que la leçon contient : bonnes conduites, dangers bien évités, chocs et chutes, et **pourquoi** le
   reste ne sert pas d'exemple (trop vite, feu rouge grillé, hors de la voie…).
3. Il choisit : « Donner à l'IA » ou « Effacer ». Avant ce choix, tout reste sur l'appareil. Donner une leçon ne donne pas
   l'accord pour la suite.

Mêmes règles que le reste : anonyme, rien près d'un autre joueur, 60 moments par jour, 180 jours sur le serveur, et le
serveur juge encore chaque moment. Pas compté : l'autopilote, le maintien de voie, l'autoroute, les quartiers et la montagne.

## Ce qui est envoyé

Une expérience = 2,5 à 8 secondes, dix images par seconde : les 102 nombres que le pilote voit (`src/ai/observation.ts`) et
les deux qu'il ou elle a répondus (pédales, volant). S'y ajoutent ce qui s'est passé et qui conduisait (joueur, TENZA
Pilote ou PNJ). Tout est vu **depuis la planche** : la même conduite 120 m plus loin donne les mêmes nombres (testé).

Jamais : nom, compte, appareil, position, heure, messages, voix. Le serveur note le jour de réception. L'adresse internet
sert à limiter les envois ; elle reste en mémoire et n'est écrite avec aucune expérience.

Limites honnêtes : comme rien ne relie une expérience à une personne, celles déjà envoyées ne peuvent pas être retrouvées
pour être retirées une par une. Les formes des rues autour de la planche pourraient aider quelqu'un de patient à deviner
une rue du jeu, pas une personne.

| Limite | Valeur |
|---|---|
| Par appareil | 60 par jour, 8 par envoi, un envoi pèse 330 ko au plus |
| Par adresse | 80 par jour |
| Gardées sur le serveur | 600 de chaque sorte, 180 jours |

## Ce qui est gardé

| Sorte | Qui | Sert à |
|---|---|---|
| `good` bonne conduite | joueur | exemple |
| `avoided` danger bien évité | joueur | exemple |
| `hit` choc, `fall` chute | tous | situation à travailler |
| `guard` le garde-fou a freiné | TENZA Pilote, PNJ | situation à travailler |
| `takeover` le joueur a repris la main | TENZA Pilote | situation à travailler |
| `stuck` coincé | PNJ | situation à travailler |

Une conduite n'est un exemple que si elle reste dans la voie (1,3 m au plus de la ligne), à 10 km/h au plus au-dessus de
la limite, dans le bon sens, sans feu grillé, sans zigzag et sans avoir eu seulement de la chance. Le jeu la juge, le
serveur la juge encore, le laboratoire aussi. **Une erreur n'est jamais imitée.**

Le joueur ne dit pas quelle ligne il suit : elle est retrouvée après coup (`src/ai/riddenLine.ts`), dans les rues de la
ville seulement. Au laboratoire, cette vue reconstruite est la même que la vraie à 0,012 près pour la planche, la ligne
jusqu'à 14 m, les obstacles et les véhicules. Plus loin, elle ignore les virages que le joueur n'avait pas encore pris :
les deux dernières secondes d'un exemple servent à les connaître et ne sont pas gardées.

Pas observé : la conduite à la main sur l'autoroute, dans les quartiers et à la montagne, les changements de voie, les
approches d'un STOP.

## Du serveur au laboratoire

1. `/admin` › « TENZA PILOT : expériences » : les nombres reçus, « Télécharger pour le laboratoire », « Tout effacer ».
   (Un fichier téléchargé n'est plus effacé par le serveur : à supprimer soi-même.)
2. `npx tsx ai/learn/session.ts tenza-experiences.jsonl --out ai/runs/session` : trie, retire les doublons et les
   conduites presque pareilles, écrit les exemples et le dosage des trajets (jusqu'à deux fois plus de ce qui a échoué
   en jeu ; rien ne change sous 20 situations).
3. `python ai/train/train.py imitate --session ai/runs/session …` ou `improve --session …` les utilise. Les exemples de
   joueurs font un seizième au plus de ce qui est imité.

Le pilote ainsi obtenu ne va pas dans le jeu : le comparer, le refuser ou revenir en arrière, c'est la phase 8.
