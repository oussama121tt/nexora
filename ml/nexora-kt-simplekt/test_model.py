"""Vérifications automatiques du modèle livré (à lancer avant une démonstration).

    python test_model.py

1. Le modèle se charge et renvoie des probabilités valides (entre 0 et 1).
2. Il reproduit exactement les prédictions de référence enregistrées à la livraison.
3. Il réagit dans le bon sens : une réponse juste fait monter la maîtrise de la
   compétence concernée, une réponse fausse la fait baisser.
4. Il ne triche pas : la réponse à une question n'influence jamais sa propre prédiction.
5. Le calcul rapide (historique calculé une seule fois) donne le même résultat
   que le calcul complet du modèle.
6. Il répond assez vite pour être appelé après chaque exercice.
"""
from __future__ import annotations

import json
import os
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)

import numpy as np  # noqa: E402

from kt.tracer import MAX_KC, Tracer  # noqa: E402

DEFAULT_MODEL = os.path.join(ROOT, "model")


def main(write_reference=False, model_dir=DEFAULT_MODEL):
    # KT.4b : dossier de modèle en argument (python test_model.py model-gi-v1) ; contrôles inchangés.
    REF = os.path.join(model_dir, "reference_predictions.json")
    kt = Tracer(model_dir)
    examples = json.load(open(os.path.join(model_dir, "examples.json"), encoding="utf-8"))
    ok = True

    def check(name, cond, detail=""):
        nonlocal ok
        ok &= bool(cond)
        print(("OK    " if cond else "ÉCHEC ") + name + (f"  ({detail})" if detail else ""))

    # 1. probabilités valides
    h = examples[1]["history"]
    m = kt.mastery(h)
    tr = kt.trace(h)
    check("probabilités dans ]0 ; 1[", all(0 < v < 1 for v in list(m.values()) + tr),
          f"{len(m)} compétences, {len(tr)} prédictions")

    # 2. prédictions de référence
    ref = {e["id"]: kt.trace(e["history"]) for e in examples}
    if write_reference:
        json.dump(ref, open(REF, "w"), indent=0)
        print("référence écrite :", REF)
    else:
        saved = json.load(open(REF))
        diff = max(abs(a - b) for k in saved for a, b in zip(saved[k], ref[k]))
        check("reproduit les prédictions de référence", diff < 1e-4, f"écart max {diff:.2e}")

    # 3. sens des mises à jour
    kc = h[-1]["kcs"][0]
    base = kt.mastery(h)[kc]
    up = kt.mastery(h + [{"question": "", "kcs": [kc], "correct": 1}] * 3)[kc]
    down = kt.mastery(h + [{"question": "", "kcs": [kc], "correct": 0}] * 3)[kc]
    check("3 réponses justes font monter la maîtrise", up > base, f"{base:.2f} -> {up:.2f}")
    check("3 réponses fausses la font baisser", down < base, f"{base:.2f} -> {down:.2f}")

    # 4. pas de fuite : changer la dernière réponse ne change pas sa propre prédiction
    flipped = h[:-1] + [dict(h[-1], correct=1 - h[-1]["correct"])]
    a, b = kt.trace(h)[-1], kt.trace(flipped)[-1]
    check("la réponse n'influence pas sa propre prédiction", abs(a - b) < 1e-9, f"{a:.4f} = {b:.4f}")

    # 5. calcul rapide = calcul complet (graphe complet, une ligne par compétence)
    items = kt._items(h)
    n, K = len(items), len(kt.kc_names)
    b = {"q": np.zeros((K, n + 1), np.int64), "kc": np.zeros((K, n + 1, MAX_KC), np.int64),
         "kw": np.zeros((K, n + 1, MAX_KC), np.float32), "r": np.zeros((K, n + 1), np.int64),
         "mask": np.ones((K, n + 1), bool)}
    for t, (q, ks, r) in enumerate(items):
        b["q"][:, t], b["r"][:, t] = q, r
        b["kc"][:, t, : len(ks)] = ks
        b["kw"][:, t, : len(ks)] = 1.0 / len(ks)
    b["kc"][:, n, 0] = np.arange(K)
    b["kw"][:, n, 0] = 1.0
    full, _ = kt.model.logits(b)
    fast = kt._candidates(items, [(0, [k]) for k in range(K)])
    diff = float(np.abs(full.data[:, n] - fast).max())
    check("calcul rapide identique au calcul complet", diff < 1e-4, f"écart max {diff:.1e}")

    # 6. temps de réponse
    t0 = time.time()
    for _ in range(10):
        kt.state(h, {"question": "", "kcs": h[0]["kcs"]})
    dt = (time.time() - t0) * 100
    check("profil complet + prédiction en moins de 500 ms", dt < 500, f"{dt:.0f} ms par appel")

    print("\nTous les tests passent." if ok else "\nAu moins un test a échoué.")
    return 0 if ok else 1


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    model = os.path.join(ROOT, args[0]) if args else DEFAULT_MODEL
    sys.exit(main(write_reference="--write-reference" in sys.argv, model_dir=model))
