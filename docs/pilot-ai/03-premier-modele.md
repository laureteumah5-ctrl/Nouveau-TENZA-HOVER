# TENZA PILOT AI — Phase 3 : premier modèle entraîné

Le premier modèle, `ai/brain/pilot-v1.pt`, a appris dans le laboratoire. **Le jeu ne l'utilise pas encore** : c'est
l'objet des phases 4 à 6.

## Comment il a appris

1. **Imitation** (10 min) : il copie le conducteur de référence, puis se fait corriger sur ses propres erreurs
   (méthode DAgger).
2. **Renforcement** (14 min) : il s'améliore seul, à partir de récompenses (méthode PPO). Les premières récompenses le
   rendaient trop pressé. Les nouvelles punissent davantage les chocs et la conduite trop près des gens et des véhicules.

Réseau : 102 nombres en entrée, deux couches de 160, 2 réponses, soit 42 562 réglages. Entraîné sur 4 cœurs, sans carte
graphique.

## Ses notes

Examens sur des trajets jamais vus à l'entraînement (numéros réservés) :

| Examen | Trajets | Modèle v1 | Conducteur de référence |
|---|---|---|---|
| Normal | 1 200 | **98,2 %** | 99,8 % |
| Difficile | 600 | **92,3 %** | 97,0 % |

- Chocs avec une personne ou un véhicule : 7 sur 1 200 trajets normaux, 8 sur 600 difficiles. Le conducteur de référence
  n'en a aucun à ces deux examens.
- Point faible : les obstacles au niveau difficile (62 % contre 90 %), puis les imprévus (86 % contre 98 %).
- Point fort : les virages serrés au niveau difficile (84 % contre 78 %).

**Il est donc encore moins sûr que le conducteur écrit à la main.** Il ne doit pas conduire un joueur dans cet état.

## Le livre des versions

```
python ai/train/brain.py add ai/runs/x.pt --note "…"   # fait passer les deux examens, puis range le modèle
python ai/train/brain.py list
```

`ai/brain/versions.json` garde toutes les notes. Un nouveau modèle ne remplace l'actuel que s'il réussit au moins aussi
bien aux deux examens et ne percute pas plus de monde. Sinon, il est rangé comme refusé.
`scripts/test-pilot-lab.ts` vérifie que le modèle retenu roule comme à son examen.
