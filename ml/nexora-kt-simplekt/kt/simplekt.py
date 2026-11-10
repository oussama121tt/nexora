"""simpleKT (Liu et al., ICLR 2023) — « simple but tough-to-beat baseline ».

Reprend fidèlement l'implémentation pyKT (pykt/models/simplekt.py) :
  * plongements de type Rasch : x_t = c_t + mu_q * d_c  (mu_q = difficulté de la
    question, initialisée à 0, régularisée L2) ; interaction
    y_t = (e_r + c_t) + mu_q * (f_r + d_c) ;
  * attention produit-scalaire ordinaire, causale STRICTE : la position t ne
    voit que les interactions < t ; la clé et la requête partagent leur
    projection (kq_same) ; la première ligne d'attention est mise à zéro ;
  * encodage positionnel sinusoïdal fixe ; tête MLP sur [h_t, x_t].
Questions multi-KC : c_t et d_c sont la moyenne des KC de la question.
Sans identifiant de question (ex. ASSIST2015), le terme de Rasch est omis.
"""
from __future__ import annotations

import numpy as np

from . import autograd as ag
from .autograd import DTYPE, Tensor
from .layers import Embedding, LayerNorm, Linear, Module, param


def sinusoidal(max_len: int, d: int) -> np.ndarray:
    pos = np.arange(max_len)[:, None]
    div = np.exp(np.arange(0, d, 2) * (-np.log(10000.0) / d))
    pe = np.zeros((max_len, d), DTYPE)
    pe[:, 0::2] = np.sin(pos * div)
    pe[:, 1::2] = np.cos(pos * div)
    return pe


class Block(Module):
    def __init__(self, d, n_heads, d_ff, dropout, rng):
        self.h, self.dk, self.p, self.rng = n_heads, d // n_heads, dropout, rng
        self.k = Linear(d, d, rng, xavier=True)   # partagé requête / clé
        self.v = Linear(d, d, rng, xavier=True)
        self.o = Linear(d, d, rng)
        self.o.b.data[...] = 0.0
        self.ln1, self.ln2 = LayerNorm(d), LayerNorm(d)
        self.f1, self.f2 = Linear(d, d_ff, rng), Linear(d_ff, d, rng)

    def _heads(self, t, B, L):
        return ag.transpose(ag.reshape(t, (B, L, self.h, self.dk)), (0, 2, 1, 3))

    def __call__(self, x, y, mask):
        B, L, d = x.shape
        k = self._heads(self.k(x), B, L)           # (B,h,L,dk) ; q == k (kq_same)
        v = self._heads(self.v(y), B, L)
        s = ag.matmul(k, ag.transpose(k, (0, 1, 3, 2))) * (1.0 / np.sqrt(self.dk))
        a = ag.masked_softmax(s, mask)            # ligne 0 = 0 (aucun passé)
        a = ag.dropout(a, self.p, self.training, self.rng)
        o = ag.reshape(ag.transpose(ag.matmul(a, v), (0, 2, 1, 3)), (B, L, d))
        x = self.ln1(x + ag.dropout(self.o(o), self.p, self.training, self.rng))
        f = self.f2(ag.dropout(ag.relu(self.f1(x)), self.p, self.training, self.rng))
        return self.ln2(x + ag.dropout(f, self.p, self.training, self.rng))


class SimpleKT(Module):
    name = "simpleKT"

    def __init__(self, n_kc: int, n_q: int = 0, d: int = 128, n_blocks: int = 2, n_heads: int = 4,
                 d_ff: int = 256, dropout: float = 0.1, fc1: int = 256, fc2: int = 256,
                 l2: float = 1e-5, max_len: int = 512, seed: int = 0, **_):
        self.rng = np.random.default_rng(seed)
        self.p, self.l2, self.use_q = dropout, l2, n_q > 0
        self.c_emb = Embedding(n_kc, d, self.rng)
        self.r_emb = Embedding(2, d, self.rng)
        if self.use_q:
            self.d_emb = Embedding(n_kc, d, self.rng)
            self.f_emb = Embedding(2, d, self.rng)
            self.mu = Embedding(n_q, d, self.rng)
            self.mu.W.data[...] = 0.0            # comme pyKT : difficultés initialisées à 0
            # (l'index 0 est réservé au remplissage / à la question neutre)
        self.blocks = [Block(d, n_heads, d_ff, dropout, self.rng) for _ in range(n_blocks)]
        self.pe = sinusoidal(max_len, d)
        self.h1 = Linear(2 * d, fc1, self.rng)
        self.h2 = Linear(fc1, fc2, self.rng)
        self.h3 = Linear(fc2, 1, self.rng)

    def embed(self, b):
        c = self.c_emb.bag(b["kc"], b["kw"])
        x, y = c, self.r_emb(b["r"]) + c
        reg = None
        if self.use_q:
            dc = self.d_emb.bag(b["kc"], b["kw"])
            mu = self.mu(b["q"])
            x = x + mu * dc
            y = y + mu * (self.f_emb(b["r"]) + dc)
            if self.l2:
                m = b["mask"][..., None].astype(DTYPE)
                reg = ag.sum_all(mu * mu * m) * self.l2
        return x, y, reg

    def logits(self, b):
        x, y, reg = self.embed(b)
        L = x.shape[1]
        pe = Tensor(self.pe[:L][None])
        h, yy = x + pe, y + pe
        mask = np.tril(np.ones((L, L), bool), k=-1)  # strictement causal
        for blk in self.blocks:
            h = blk(h, yy, mask)
        z = ag.concat([h, x], axis=-1)
        z = ag.dropout(ag.relu(self.h1(z)), self.p, self.training, self.rng)
        z = ag.dropout(ag.relu(self.h2(z)), self.p, self.training, self.rng)
        out = ag.reshape(self.h3(z), (x.shape[0], L))
        return out, reg

    def forward(self, b):
        out, reg = self.logits(b)
        return ag.index(out, (slice(None), slice(1, None))), reg

    def mastery(self, b, n_kc):
        """Maîtrise par compétence après l'historique b (B, K) : probabilité de
        réussir une question « moyenne » (mu_q = 0) de chaque KC, ajoutée comme
        interaction suivante (sa réponse n'est jamais vue : masque causal)."""
        self.eval()
        B, L = b["r"].shape
        pad = lambda a: np.concatenate([a, np.zeros((B, 1) + a.shape[2:], a.dtype)], axis=1)
        base = {k: pad(v) for k, v in b.items()}
        pos = b["mask"].sum(1).astype(int)  # première case libre
        rows = np.arange(B)
        base["mask"][rows, pos] = True
        out = np.zeros((B, n_kc), DTYPE)
        for k in range(n_kc):
            bb = dict(base, kc=base["kc"].copy(), kw=base["kw"].copy(), q=base["q"].copy())
            bb["kc"][rows, pos] = 0
            bb["kc"][rows, pos, 0] = k
            bb["kw"][rows, pos] = 0.0
            bb["kw"][rows, pos, 0] = 1.0
            bb["q"][rows, pos] = 0  # index 0 = question neutre (mu = 0, jamais entraîné)
            lg, _ = self.logits(bb)
            out[:, k] = 1.0 / (1.0 + np.exp(-lg.data[rows, pos]))
        return out
