"""Moteur minimal de différentiation automatique (mode inverse) sur NumPy.

Pourquoi ce fichier ?
    Le pipeline doit tourner sans GPU ni PyTorch (machine étudiante, serveur
    léger). Ce moteur couvre exactement les opérations nécessaires à DKT
    (LSTM) et à simpleKT (attention) : il est vérifié par différences finies
    dans tests/test_gradcheck.py.

Principe : chaque opération crée un Tensor qui garde ses parents et une
fonction `_backward(g)` qui propage le gradient vers eux. `backward()` parcourt
le graphe en ordre topologique inverse.
"""
from __future__ import annotations

import os

import numpy as np

# float64 uniquement pour les tests de gradient (NEXORA_KT_FLOAT64=1)
DTYPE = np.float64 if os.environ.get("NEXORA_KT_FLOAT64") else np.float32


class Tensor:
    __slots__ = ("data", "grad", "parents", "_backward", "requires_grad", "name")

    def __init__(self, data, parents=(), backward=None, requires_grad=False, name=None):
        if not isinstance(data, np.ndarray) or data.dtype != DTYPE:
            data = np.asarray(data, dtype=DTYPE)
        self.data = data
        self.grad = None
        self.parents = parents
        self._backward = backward
        self.requires_grad = requires_grad or any(p.requires_grad for p in parents)
        self.name = name

    @property
    def shape(self):
        return self.data.shape

    def __repr__(self):
        return f"Tensor(shape={self.data.shape}, requires_grad={self.requires_grad})"

    # --- opérateurs usuels -------------------------------------------------
    def __add__(self, other):
        return add(self, _wrap(other))

    __radd__ = __add__

    def __sub__(self, other):
        return add(self, neg(_wrap(other)))

    def __rsub__(self, other):
        return add(_wrap(other), neg(self))

    def __mul__(self, other):
        return mul(self, _wrap(other))

    __rmul__ = __mul__

    def __neg__(self):
        return neg(self)

    def __matmul__(self, other):
        return matmul(self, other)

    # --- rétropropagation ----------------------------------------------------
    def backward(self, grad=None):
        topo, seen, stack = [], set(), [(self, False)]
        while stack:  # DFS itératif (pas de limite de récursion)
            node, processed = stack.pop()
            if processed:
                topo.append(node)
                continue
            if id(node) in seen:
                continue
            seen.add(id(node))
            stack.append((node, True))
            for p in node.parents:
                if p.requires_grad and id(p) not in seen:
                    stack.append((p, False))
        self.grad = np.ones_like(self.data) if grad is None else grad.astype(DTYPE)
        for node in reversed(topo):
            if node._backward is not None and node.grad is not None:
                node._backward(node.grad)
                if node.parents:  # libère la mémoire des nœuds intermédiaires
                    node.grad = None


def _wrap(x):
    return x if isinstance(x, Tensor) else Tensor(x)


def _acc(t: Tensor, g: np.ndarray):
    if not t.requires_grad:
        return
    g = g.astype(DTYPE, copy=False)
    t.grad = g if t.grad is None else t.grad + g


def _unbroadcast(g: np.ndarray, shape) -> np.ndarray:
    while g.ndim > len(shape):
        g = g.sum(axis=0)
    for i, s in enumerate(shape):
        if s == 1 and g.shape[i] != 1:
            g = g.sum(axis=i, keepdims=True)
    return g


# ---------------------------------------------------------------------------
# Opérations élémentaires
# ---------------------------------------------------------------------------
def add(a: Tensor, b: Tensor) -> Tensor:
    out = Tensor(a.data + b.data, (a, b))

    def bw(g):
        _acc(a, _unbroadcast(g, a.shape))
        _acc(b, _unbroadcast(g, b.shape))

    out._backward = bw
    return out


def neg(a: Tensor) -> Tensor:
    out = Tensor(-a.data, (a,))
    out._backward = lambda g: _acc(a, -g)
    return out


def mul(a: Tensor, b: Tensor) -> Tensor:
    out = Tensor(a.data * b.data, (a, b))

    def bw(g):
        if a.requires_grad:
            _acc(a, _unbroadcast(g * b.data, a.shape))
        if b.requires_grad:
            _acc(b, _unbroadcast(g * a.data, b.shape))

    out._backward = bw
    return out


def matmul(a: Tensor, b: Tensor) -> Tensor:
    """Produit matriciel (batché) de même rang, sans broadcasting de lots."""
    out = Tensor(np.matmul(a.data, b.data), (a, b))

    def bw(g):
        if a.requires_grad:
            _acc(a, np.matmul(g, np.swapaxes(b.data, -1, -2)))
        if b.requires_grad:
            _acc(b, np.matmul(np.swapaxes(a.data, -1, -2), g))

    out._backward = bw
    return out


def linear(x: Tensor, W: Tensor, b: Tensor | None = None) -> Tensor:
    """y = x @ W + b pour x de forme (..., D) et W de forme (D, H)."""
    lead = x.shape[:-1]
    x2 = x.data.reshape(-1, x.shape[-1])
    y = x2 @ W.data
    if b is not None:
        y = y + b.data
    out = Tensor(y.reshape(*lead, W.shape[1]), (x, W) if b is None else (x, W, b))

    def bw(g):
        g2 = g.reshape(-1, W.shape[1])
        if x.requires_grad:
            _acc(x, (g2 @ W.data.T).reshape(x.shape))
        _acc(W, x2.T @ g2)
        if b is not None:
            _acc(b, g2.sum(axis=0))

    out._backward = bw
    return out


def sigmoid(a: Tensor) -> Tensor:
    s = _sigmoid_np(a.data)
    out = Tensor(s, (a,))
    out._backward = lambda g: _acc(a, g * s * (1.0 - s))
    return out


def tanh(a: Tensor) -> Tensor:
    t = np.tanh(a.data)
    out = Tensor(t, (a,))
    out._backward = lambda g: _acc(a, g * (1.0 - t * t))
    return out


def relu(a: Tensor) -> Tensor:
    m = a.data > 0
    out = Tensor(a.data * m, (a,))
    out._backward = lambda g: _acc(a, g * m)
    return out


def reshape(a: Tensor, shape) -> Tensor:
    out = Tensor(a.data.reshape(shape), (a,))
    out._backward = lambda g: _acc(a, g.reshape(a.shape))
    return out


def transpose(a: Tensor, axes) -> Tensor:
    inv = np.argsort(axes)
    out = Tensor(np.transpose(a.data, axes), (a,))
    out._backward = lambda g: _acc(a, np.transpose(g, inv))
    return out


def concat(ts, axis=-1) -> Tensor:
    out = Tensor(np.concatenate([t.data for t in ts], axis=axis), tuple(ts))
    sizes = np.cumsum([t.shape[axis] for t in ts])[:-1]

    def bw(g):
        for t, gi in zip(ts, np.split(g, sizes, axis=axis)):
            _acc(t, gi)

    out._backward = bw
    return out


def dropout(a: Tensor, p: float, training: bool, rng: np.random.Generator) -> Tensor:
    if not training or p <= 0:
        return a
    m = (rng.random(a.shape) >= p).astype(DTYPE) / (1.0 - p)
    out = Tensor(a.data * m, (a,))
    out._backward = lambda g: _acc(a, g * m)
    return out


def index(a: Tensor, key) -> Tensor:
    """Indexation basique (tranches), ex. index(y, (slice(None), slice(0, -1)))."""
    out = Tensor(a.data[key], (a,))

    def bw(g):
        ga = np.zeros_like(a.data)
        ga[key] += g
        _acc(a, ga)

    out._backward = bw
    return out


def sum_all(a: Tensor) -> Tensor:
    out = Tensor(np.array(a.data.sum(), dtype=DTYPE), (a,))
    out._backward = lambda g: _acc(a, np.broadcast_to(g, a.shape).copy())
    return out


# ---------------------------------------------------------------------------
# Plongements (embeddings)
# ---------------------------------------------------------------------------
def embedding(W: Tensor, idx: np.ndarray) -> Tensor:
    out = Tensor(W.data[idx], (W,))

    def bw(g):
        gw = np.zeros_like(W.data)
        np.add.at(gw, idx.ravel(), g.reshape(-1, W.shape[1]))
        _acc(W, gw)

    out._backward = bw
    return out


def embedding_bag(W: Tensor, idx: np.ndarray, w: np.ndarray) -> Tensor:
    """Moyenne pondérée de plongements : out[..] = sum_m w[..,m] * W[idx[..,m]].

    Sert aux questions multi-compétences (w = 1/nb_KC, 0 sur le remplissage).
    """
    e = W.data[idx]  # (..., M, D)
    out = Tensor((e * w[..., None]).sum(axis=-2), (W,))

    def bw(g):
        gw = np.zeros_like(W.data)
        contrib = g[..., None, :] * w[..., None]  # (..., M, D)
        np.add.at(gw, idx.ravel(), contrib.reshape(-1, W.shape[1]))
        _acc(W, gw)

    out._backward = bw
    return out


def gather_mean(x: Tensor, idx: np.ndarray, w: np.ndarray) -> Tensor:
    """out[b,t] = sum_m w[b,t,m] * x[b,t,idx[b,t,m]]  (x : (B,L,K))."""
    vals = np.take_along_axis(x.data, idx, axis=-1)  # (B,L,M)
    out = Tensor((vals * w).sum(axis=-1), (x,))

    def bw(g):
        gx = np.zeros_like(x.data)
        for m in range(idx.shape[-1]):
            tmp = np.zeros_like(x.data)
            np.put_along_axis(tmp, idx[..., m:m + 1], (g * w[..., m])[..., None], axis=-1)
            gx += tmp
        _acc(x, gx)

    out._backward = bw
    return out


# ---------------------------------------------------------------------------
# Blocs fusionnés (plus rapides et plus stables numériquement)
# ---------------------------------------------------------------------------
def masked_softmax(scores: Tensor, mask: np.ndarray) -> Tensor:
    """Softmax sur le dernier axe ; les lignes entièrement masquées valent 0."""
    s = np.where(mask, scores.data, -1e9)
    s = s - s.max(axis=-1, keepdims=True)
    e = np.exp(s) * mask
    den = e.sum(axis=-1, keepdims=True)
    p = np.where(den > 0, e / np.maximum(den, 1e-30), 0.0).astype(DTYPE)
    out = Tensor(p, (scores,))

    def bw(g):
        _acc(scores, p * (g - (g * p).sum(axis=-1, keepdims=True)))

    out._backward = bw
    return out


def layer_norm(x: Tensor, gamma: Tensor, beta: Tensor, eps: float = 1e-5) -> Tensor:
    mu = x.data.mean(axis=-1, keepdims=True)
    xc = x.data - mu
    var = (xc * xc).mean(axis=-1, keepdims=True)
    inv = 1.0 / np.sqrt(var + eps)
    xhat = xc * inv
    out = Tensor(xhat * gamma.data + beta.data, (x, gamma, beta))

    def bw(g):
        D = x.shape[-1]
        gxhat = g * gamma.data
        gx = inv / D * (D * gxhat - gxhat.sum(-1, keepdims=True)
                        - xhat * (gxhat * xhat).sum(-1, keepdims=True))
        _acc(x, gx)
        _acc(gamma, (g * xhat).reshape(-1, D).sum(0))
        _acc(beta, g.reshape(-1, D).sum(0))

    out._backward = bw
    return out


def lstm(x: Tensor, W_ih: Tensor, W_hh: Tensor, b: Tensor) -> Tensor:
    """LSTM monocouche, entrée (B,L,E) -> états cachés (B,L,H). Portes [i,f,g,o]."""
    B, L, _ = x.shape
    H = W_hh.shape[0]
    xp = (x.data.reshape(B * L, -1) @ W_ih.data + b.data).reshape(B, L, 4 * H)
    h = np.zeros((B, H), DTYPE)
    c = np.zeros((B, H), DTYPE)
    hs = np.empty((B, L, H), DTYPE)
    cache = []
    for t in range(L):
        z = xp[:, t] + h @ W_hh.data
        i = _sigmoid_np(z[:, :H])
        f = _sigmoid_np(z[:, H:2 * H])
        gg = np.tanh(z[:, 2 * H:3 * H])
        o = _sigmoid_np(z[:, 3 * H:])
        c_new = f * c + i * gg
        tc = np.tanh(c_new)
        h_new = o * tc
        cache.append((i, f, gg, o, c, tc, h))
        h, c = h_new, c_new
        hs[:, t] = h
    out = Tensor(hs, (x, W_ih, W_hh, b))

    def bw(g):
        dxp = np.empty((B, L, 4 * H), DTYPE)
        dWhh = np.zeros_like(W_hh.data)
        dh_next = np.zeros((B, H), DTYPE)
        dc_next = np.zeros((B, H), DTYPE)
        for t in range(L - 1, -1, -1):
            i, f, gg, o, c_prev, tc, h_prev = cache[t]
            dh = g[:, t] + dh_next
            do = dh * tc
            dc = dh * o * (1.0 - tc * tc) + dc_next
            di = dc * gg
            dgg = dc * i
            df = dc * c_prev
            dc_next = dc * f
            dz = np.concatenate([di * i * (1 - i), df * f * (1 - f),
                                 dgg * (1 - gg * gg), do * o * (1 - o)], axis=1)
            dWhh += h_prev.T @ dz
            dh_next = dz @ W_hh.data.T
            dxp[:, t] = dz
        dxp2 = dxp.reshape(B * L, 4 * H)
        _acc(x, (dxp2 @ W_ih.data.T).reshape(x.shape))
        _acc(W_ih, x.data.reshape(B * L, -1).T @ dxp2)
        _acc(W_hh, dWhh)
        _acc(b, dxp2.sum(0))

    out._backward = bw
    return out


def bce_with_logits(logits: Tensor, y: np.ndarray, mask: np.ndarray) -> Tensor:
    """Entropie croisée binaire moyenne sur les positions où mask=1 (stable)."""
    z = logits.data
    n = max(float(mask.sum()), 1.0)
    loss = (np.maximum(z, 0) - z * y + np.log1p(np.exp(-np.abs(z)))) * mask
    out = Tensor(np.array(loss.sum() / n, dtype=DTYPE), (logits,))
    out._backward = lambda g: _acc(logits, g * (_sigmoid_np(z) - y) * mask / n)
    return out


def _sigmoid_np(z):
    return (0.5 * (1.0 + np.tanh(0.5 * z))).astype(DTYPE, copy=False)
