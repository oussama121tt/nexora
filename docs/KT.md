# Knowledge Tracing (simpleKT) — lien avec la tutrice 3D (mode test)

Statut : **test**. Les compétences utilisées sont celles d'ASSISTments 2009 (maths, noms anglais) :
c'est une démonstration du lien, pas encore les compétences NEXORA. Le modèle n'est pas modifié.

## Pièces

| Pièce | Rôle |
|---|---|
| `ml/nexora-kt-simplekt/` | Service Python autonome (NumPy seulement), `app.py`, port 8765. Poids `model/weights.npz` non versionnés (à copier à la main) |
| `scripts/kt.mjs` + script npm `kt` | Lance le service sans navigateur (`npm run kt`) |
| `server/src/kt/` | Client HTTP du service (timeout 2 s), stockage des sessions, calcul du profil |
| `server/src/routes/kt.ts` | Routes `/api/kt/*` |
| `server/src/routes/chat.ts` | Ajoute le bloc de profil au prompt système (seulement si la session a des réponses KT) |
| `client/src/kt/` | Panneau de test, appels API, identifiant de session |

## Lancer

1. `npm run kt` (sert `http://127.0.0.1:8765`). Python : `KT_PYTHON`, sinon `.venv` du service, `py -3`, `python` ou `python3`, avec NumPy.
   Dossier du service : `KT_SERVICE_DIR` (prioritaire), sinon `ml/nexora-kt-simplekt`.
   Port : `KT_PORT` ; si vous le changez, réglez aussi `KT_URL` côté serveur.
   Le lanceur limite NumPy à un thread (`OPENBLAS_NUM_THREADS=1` et équivalents) : sur machine chargée, les threads en attente ralentissaient les petits calculs. Une variable déjà définie reste prioritaire.
2. Serveur `npm run dev:server` (`KT_URL`, défaut `http://127.0.0.1:8765` ; `KT_TIMEOUT_MS`, défaut 2000).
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

Panne du service : `503 {"error":"service KT indisponible","code":"KT_UNAVAILABLE","reason":...}` avec
- `reason: "timeout"` : le service a répondu après `KT_TIMEOUT_MS` (panneau : « Service KT lent, nouvel essai… », un seul nouvel essai automatique) ;
- `reason: "unreachable"` : aucune réponse (service arrêté) ou réponse en erreur (panneau : « Service KT arrêté : lancer npm run kt »).

Les boutons du panneau restent actifs dans les deux cas. Une réponse n'est enregistrée que si le calcul a réussi.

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
- Les poids (`ml/nexora-kt-simplekt/model/weights.npz`, ≈ 9,6 Mo) sont ignorés par git : le service ne tourne pas après un clone tant qu'on ne les a pas copiés.
- Le zip d'origine `ml/nexora-kt-simplekt.zip` est ignoré (`ml/*.zip`).
- Les calculs du service sont rapides (`test_model.py` affiche le temps par appel) ; l'historique est calculé une fois puis chaque compétence est une requête d'attention (`trace: false` pour ne pas calculer les prédictions de chaque réponse).
