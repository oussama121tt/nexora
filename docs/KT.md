# Knowledge Tracing (simpleKT) — lien avec la tutrice 3D (mode test)

Statut : **test**. Les compétences utilisées sont celles d'ASSISTments 2009 (maths, noms anglais) :
c'est une démonstration du lien, pas encore les compétences NEXORA. Le modèle n'est pas modifié.

## Pièces

| Pièce | Rôle |
|---|---|
| `nexora-kt-simplekt/nexora-kt-simplekt/` (dossier frère, hors dépôt) | Service Python autonome (NumPy seulement), `app.py`, port 8765 |
| `scripts/kt.mjs` + script npm `kt` | Lance le service sans navigateur (`npm run kt`) |
| `server/src/kt/` | Client HTTP du service (timeout 2 s), stockage des sessions, calcul du profil |
| `server/src/routes/kt.ts` | Routes `/api/kt/*` |
| `server/src/routes/chat.ts` | Ajoute le bloc de profil au prompt système (seulement si la session a des réponses KT) |
| `client/src/kt/` | Panneau de test, appels API, identifiant de session |

## Lancer

1. `npm run kt` (sert `http://127.0.0.1:8765`). Python : `KT_PYTHON`, sinon `py -3`, `python` ou `python3`, avec NumPy.
   Dossier du service : `KT_SERVICE_DIR` (défaut : `../nexora-kt-simplekt/nexora-kt-simplekt`).
2. Serveur `npm run dev:server` (la variable `KT_URL`, défaut `http://127.0.0.1:8765`).
3. Client avec `?kt=1` ajouté à l'URL. Sans ce switch, aucun panneau et aucun code KT n'est exécuté.

## Routes (`x-nexora-session` obligatoire, sauf `skills`)

| Méthode et route | Effet |
|---|---|
| `GET /api/kt/skills` | Compétences triées par nom + exemples |
| `POST /api/kt/answer` `{kc, correct}` | Ajoute une réponse. Renvoie `worked`, `gaps`, `candidate` |
| `POST /api/kt/predict` `{kc}` | Chance de réussite prédite (lecture seule) |
| `POST /api/kt/load-example` `{id}` | Remplace l'historique par celui d'un exemple |
| `POST /api/kt/reset` | Efface l'historique de la session |
| `GET /api/kt/profile` | Profil courant |
| `GET /api/kt/debug-prompt` | Bloc injecté pour la session (hors production) |

Service arrêté, délai dépassé (2 s) ou réponse en erreur : `503 {"error":"service KT indisponible"}`.
Une réponse n'est enregistrée que si le calcul a réussi.

## Règles

- Lacune : compétence travaillée dans la session avec maîtrise < 0,60. Point fort : ≥ 0,80.
- `n` = nombre de réponses sur la compétence, `ok` = nombre de réponses justes.
- Sessions en mémoire uniquement : 500 réponses par session, 200 sessions, expiration 2 h.
- Le prompt n'est enrichi qu'avec un profil déjà calculé : aucun appel au moteur pendant le chat.

## Bloc injecté (exemple, 5 lignes)

```
Profil de l'étudiant estimé par le moteur de Knowledge Tracing.
Lacunes : Ratio (30 %), Algebra (45 %).
Points forts : Geometry (86 %).
Si la question s'y rapporte, commence par la lacune la plus faible, explique simplement et propose un exercice court.
Ne cite les pourcentages que si l'étudiant demande son niveau.
```

## Limites connues

- Compétences d'exemple (ASSISTments), pas les compétences NEXORA.
- État en mémoire du serveur : perdu au redémarrage.
- Le service KT n'est pas versionné ici ; ses poids (`model/weights.npz`, ≈ 9,6 Mo) restent hors dépôt.
