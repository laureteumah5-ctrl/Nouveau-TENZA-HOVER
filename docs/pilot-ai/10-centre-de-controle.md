# TENZA AI CONTROL CENTER (phase 9)

Une page pour les développeurs, à l'adresse `/admin/pilot` (même connexion que `/admin`, lien dans la section « TENZA
PILOT : expériences »). Elle répond à trois questions : est-ce que l'IA conduit, est-ce qu'elle est bonne, est-ce qu'elle
progresse. Code : `server/controlCenter.ts`.

## D'où viennent les chiffres

Aucun n'est écrit à la main dans la page, et ce qui ne peut pas être lu s'affiche « inconnu » ou « pas encore mesuré ».

| Affiché | Lu dans |
|---|---|
| État, version, date de la dernière mise à jour | `ai/brain/versions.json` |
| Trajets réussis, touchés, temps moyen, temps au-dessus de la limite | le dernier rapport du juge sur le pilote actuel, sinon son examen d'entrée |
| Progression, version par version | les deux examens de chaque version acceptée |
| Séances d'entraînement | `ai/brain/sessions.json` (laboratoire) et la branche `tenza-pilot-reports` (robot de nuit) |
| Examens des candidats | les rapports du juge, gardés avec leur séance |
| Expériences, ce que les joueurs lui apprennent | le stockage des expériences (nombres seulement) |
| Prochain et dernier entraînement | GitHub Actions, lu en public, sans clé, au plus toutes les 10 minutes |

`ai/learn/sessions.ts` fabrique une séance à partir du journal écrit par `train.py` et du rapport du juge. Les séances
faites avant la version 2.48 ont été relues dans leurs journaux d'origine ; celles d'avant la phase 8 n'ont pas de rapport
du juge, qui n'existait pas encore : elles sont notées « pas passée devant le juge ».

Le robot de nuit note chaque séance sur la branche `tenza-pilot-reports`, réservée à ça : rien n'est mis en ligne depuis
elle. Ses courts essais y sont marqués comme des essais et ne comptent ni dans les séances, ni dans les notes du pilote.

## Limites

- Revenir en arrière ou arrêter se fait depuis GitHub (lien en bas de la page) : le serveur du jeu n'a aucune clé GitHub,
  et n'en a pas besoin.
- GitHub peut lancer le robot avec du retard : l'heure affichée est celle prévue.
- `scripts/test-control-center.ts` vérifie les chiffres, les pannes de GitHub, l'accès réservé et l'heure du robot.
