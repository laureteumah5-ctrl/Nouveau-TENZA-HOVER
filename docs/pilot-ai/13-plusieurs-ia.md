# TENZA PILOT AI — plusieurs IA sur la même route

Avant, chaque IA s'entraînait seule : les autres véhicules suivaient un programme simple. Maintenant, une partie des
trajets se fait sur une **route partagée** (`ai/lab/together.ts`), où les autres sont aussi des IA, chacune avec sa
planche, sa vitesse et sa distance de sécurité. L'idée vient de PufferDrive (étude des simulateurs libres) ; aucun code
n'en est repris : tout roule dans la physique de Tenza Hover.

## La route

- Deux sens, 1 à 6 IA à la fois ; quand l'une arrive, une autre peut prendre sa place (18 trajets par route au plus).
- Des feux, les mêmes pour toutes, et des piétons immobiles à contourner.
- Chaque IA voit les autres comme des hoverboarders, avec les capteurs habituels : l'observation ne change pas.
- Entre deux décisions (0,1 s), les autres avancent à leur vitesse du moment ; puis tout le monde est remis à sa vraie place.
- Un choc est compté à celle qui **rentre** dans l'autre, jamais à celle qui est devant.

Pas encore : carrefours où les IA se croisent, véhicules programmés mêlés aux IA.

## Entraînement et jugement

- Entraînement : poids 3 dans le mélange des trajets (comme les distances et les piétons immobiles). Le choix du
  meilleur pilote d'une séance regarde aussi 24 routes partagées.
- Juge : un examen de plus, 60 routes nouvelles à 4 IA. Les règles sont les mêmes qu'ailleurs : personne de touché, pas
  moins bon que le pilote actuel. Le juge est donc plus sévère qu'avant, jamais moins. Réussir mieux cet examen ne suffit
  pas pour être accepté.

## Mesures (25 décembre 2026)

300 routes jamais utilisées pour l'entraînement, 4 IA sur chacune, avec le garde-fou :

| | Réussis | Bloqués | Sortis de la voie | Choc |
|---|---|---|---|---|
| Version 3 (celle du jeu) | 1 146 sur 1 200 (95,5 %) | 51 | 2 | 1 |
| Après 9 minutes d'entraînement à plusieurs | 1 146 sur 1 200 (95,5 %) | 49 | 3 | 2 |

**Pas de progrès mesuré en 9 minutes.** Cet essai vérifie que l'entraînement à plusieurs fonctionne, pas qu'il améliore
déjà l'IA ; son résultat n'est pas gardé. La faiblesse à travailler est claire : rester bloqué, souvent près d'un piéton
immobile.
