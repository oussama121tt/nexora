"""Chargement du modèle simpleKT entraîné et fonctions d'inférence.

    from kt.tracer import Tracer
    kt = Tracer("model")
    historique = [{"question": "51424", "kcs": ["1"], "correct": 1}, ...]
    kt.mastery(historique)                      # {"1": 0.91, "2": 0.47, ...}
    kt.predict_next(historique, "51435", ["1"])  # 0.83
    kt.trace(historique)                        # prédiction faite AVANT chaque réponse

Toutes les probabilités sont calibrées (température apprise sur la validation).

Inférence rapide : l'attention de simpleKT est strictement causale, donc les
états de l'historique ne dépendent pas de la question qu'on évalue ensuite.
On calcule l'historique UNE fois, puis chaque question candidate (une par
compétence pour le profil) n'est qu'une requête d'attention sur cet historique.
Résultat identique au calcul complet (écart < 1e-5, vérifié par test_model.py),
pour un coût d'environ 100 fois moindre. Calcul en NumPy pur, sans graphe de gradients.
"""
from __future__ import annotations

import json
import os

import numpy as np

from .simplekt import SimpleKT

MAX_KC = 4      # compétences par question au plus (comme à l'entraînement)
MAX_LEN = 200   # longueur des séquences vues à l'entraînement


def _lin(x, lin):
    y = x @ lin.W.data
    return y + lin.b.data if lin.b is not None else y


def _ln(x, ln, eps=1e-5):
    mu = x.mean(-1, keepdims=True)
    var = ((x - mu) ** 2).mean(-1, keepdims=True)
    return (x - mu) / np.sqrt(var + eps) * ln.gamma.data + ln.beta.data


def _softmax(s):
    s = s - s.max(-1, keepdims=True)
    e = np.exp(s)
    return e / e.sum(-1, keepdims=True)


class Tracer:
    def __init__(self, model_dir: str):
        meta = json.load(open(os.path.join(model_dir, "model.json"), encoding="utf-8"))
        self.model = SimpleKT(**meta["config"])
        w = np.load(os.path.join(model_dir, "weights.npz"))
        self.model.load_state_dict({k: w[k] for k in w.files})
        self.model.eval()
        self.T = float(meta.get("metrics", {}).get("temperature", 1.0))
        self.kc_names = list(meta["kc_names"])
        self.kc_id = {k: i for i, k in enumerate(self.kc_names)}
        self.q_id = {q: i + 1 for i, q in enumerate(meta["q_names"])}  # 0 = question nouvelle
        m = self.model
        self.C = m.c_emb.W.data
        self.R = m.r_emb.W.data
        self.D = m.d_emb.W.data if m.use_q else None
        self.F = m.f_emb.W.data if m.use_q else None
        self.MU = m.mu.W.data if m.use_q else None

    # --- encodage -----------------------------------------------------------
    def _items(self, history):
        out = []
        for it in history:
            ks = [self.kc_id[str(k)] for k in it["kcs"] if str(k) in self.kc_id][:MAX_KC]
            if ks:
                out.append((self.q_id.get(str(it.get("question")), 0), ks, int(it.get("correct", 0))))
        return out[-(MAX_LEN - 1):]

    def _x(self, q, ks):
        """Plongement de question (Rasch) : c + mu_q * d_c."""
        c = self.C[ks].mean(0)
        if self.MU is None:
            return c, c
        dc = self.D[ks].mean(0)
        return c + self.MU[q] * dc, dc

    def _history(self, items):
        """États de l'historique : entrées de chaque bloc (n, d) et flux des valeurs."""
        m = self.model
        n = len(items)
        d = self.C.shape[1]
        x = np.zeros((n, d), np.float32)
        y = np.zeros((n, d), np.float32)
        for t, (q, ks, r) in enumerate(items):
            xt, dc = self._x(q, ks)
            c = self.C[ks].mean(0)
            x[t] = xt
            y[t] = self.R[r] + c + (self.MU[q] * (self.F[r] + dc) if self.MU is not None else 0)
        pe = m.pe[:n]
        h, yy = x + pe, y + pe
        hs = []
        mask = np.tril(np.ones((n, n), bool), k=-1)
        for blk in m.blocks:
            hs.append(h)
            h = self._block(blk, h, h, yy, mask)
        return x, hs, h, yy

    def _block(self, blk, q_in, h_hist, yy_hist, mask):
        """Un bloc d'attention : requêtes q_in (Q, d) sur l'historique (n, d)."""
        H, dk = blk.h, blk.dk
        Q, n, d = q_in.shape[0], h_hist.shape[0], q_in.shape[1]
        q = _lin(q_in, blk.k).reshape(Q, H, dk).transpose(1, 0, 2)          # requête et clé partagent
        k = _lin(h_hist, blk.k).reshape(n, H, dk).transpose(1, 0, 2)        # leur projection (kq_same)
        v = _lin(yy_hist, blk.v).reshape(n, H, dk).transpose(1, 0, 2)
        if n:
            s = q @ k.transpose(0, 2, 1) / np.sqrt(dk)                      # (H, Q, n)
            if mask is not None:
                s = np.where(mask, s, -1e9)
            a = _softmax(s)
            if mask is not None:
                a = a * mask.any(-1, keepdims=True)                          # ligne sans passé -> 0
            o = (a @ v).transpose(1, 0, 2).reshape(Q, d)
        else:
            o = np.zeros((Q, d), np.float32)
        x = _ln(q_in + _lin(o, blk.o), blk.ln1)
        return _ln(x + _lin(np.maximum(_lin(x, blk.f1), 0), blk.f2), blk.ln2)

    def _head(self, h, x):
        m = self.model
        z = np.concatenate([h, x], -1)
        z = np.maximum(_lin(z, m.h1), 0)
        z = np.maximum(_lin(z, m.h2), 0)
        return _lin(z, m.h3)[:, 0]

    def _candidates(self, items, cands):
        """Logits de questions candidates [(q, ks)] posées juste après l'historique."""
        m = self.model
        n = len(items)
        _, hs, _, yy = self._history(items)
        xc = np.stack([self._x(q, ks)[0] for q, ks in cands]).astype(np.float32)
        c = xc + m.pe[n]
        for blk, h_in in zip(m.blocks, hs):
            c = self._block(blk, c, h_in, yy, None)
        return self._head(c, xc)

    def _prob(self, logit):
        return 1.0 / (1.0 + np.exp(-np.asarray(logit, float) / self.T))

    # --- API ----------------------------------------------------------------
    def predict_next(self, history, question, kcs) -> float:
        """Probabilité de réussir `question` maintenant (avant de répondre)."""
        ks = [self.kc_id[str(k)] for k in kcs if str(k) in self.kc_id][:MAX_KC]
        if not ks:
            raise ValueError("aucune compétence connue du modèle")
        lg = self._candidates(self._items(history), [(self.q_id.get(str(question), 0), ks)])
        return float(self._prob(lg[0]))

    def trace(self, history) -> list:
        """Pour chaque réponse de l'historique, la probabilité prédite juste avant."""
        items = self._items(history)
        if not items:
            return []
        x, _, h, _ = self._history(items)
        return [float(p) for p in self._prob(self._head(h, x))]

    def mastery(self, history) -> dict:
        """Maîtrise de chaque compétence = probabilité de réussir maintenant une
        question de difficulté moyenne (question neutre) de cette compétence."""
        lg = self._candidates(self._items(history), [(0, [k]) for k in range(len(self.kc_names))])
        return {name: float(v) for name, v in zip(self.kc_names, self._prob(lg))}

    def state(self, history, candidate=None, with_trace=True) -> dict:
        """Tout en un seul passage sur l'historique (utilisé par le serveur)."""
        items = self._items(history)
        K = len(self.kc_names)
        cands = [(0, [k]) for k in range(K)]
        if candidate and candidate.get("kcs"):
            ks = [self.kc_id[str(k)] for k in candidate["kcs"] if str(k) in self.kc_id][:MAX_KC]
            if ks:
                cands.append((self.q_id.get(str(candidate.get("question", "")), 0), ks))
        p = self._prob(self._candidates(items, cands))
        out = {"mastery": {name: float(v) for name, v in zip(self.kc_names, p[:K])}}
        if len(cands) > K:
            out["candidate"] = float(p[K])
        if with_trace:
            out["trace"] = self.trace(history)
        return out
