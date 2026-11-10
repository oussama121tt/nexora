"""Couches de base (initialisations identiques à PyTorch) et optimiseur Adam."""
from __future__ import annotations

import numpy as np

from . import autograd as ag
from .autograd import DTYPE, Tensor


class Module:
    """Conteneur de paramètres : liste récursive des Tensors entraînables."""

    training = True

    def parameters(self):
        params = []
        for v in self.__dict__.values():
            if isinstance(v, Tensor) and v.requires_grad:
                params.append(v)
            elif isinstance(v, Module):
                params.extend(v.parameters())
            elif isinstance(v, (list, tuple)):
                for it in v:
                    if isinstance(it, Module):
                        params.extend(it.parameters())
        return params

    def named_parameters(self, prefix=""):
        out = {}
        for k, v in self.__dict__.items():
            if isinstance(v, Tensor) and v.requires_grad:
                out[prefix + k] = v
            elif isinstance(v, Module):
                out.update(v.named_parameters(prefix + k + "."))
            elif isinstance(v, (list, tuple)):
                for j, it in enumerate(v):
                    if isinstance(it, Module):
                        out.update(it.named_parameters(f"{prefix}{k}.{j}."))
        return out

    def train(self, mode=True):
        self.training = mode
        for v in self.__dict__.values():
            if isinstance(v, Module):
                v.train(mode)
            elif isinstance(v, (list, tuple)):
                for it in v:
                    if isinstance(it, Module):
                        it.train(mode)
        return self

    def eval(self):
        return self.train(False)

    def state_dict(self):
        return {k: v.data.copy() for k, v in self.named_parameters().items()}

    def load_state_dict(self, sd):
        for k, v in self.named_parameters().items():
            v.data[...] = sd[k]


def param(arr, name=None):
    return Tensor(np.asarray(arr, dtype=DTYPE), requires_grad=True, name=name)


class Linear(Module):
    def __init__(self, d_in, d_out, rng, bias=True, xavier=False):
        if xavier:
            a = np.sqrt(6.0 / (d_in + d_out))
        else:  # défaut PyTorch (kaiming uniform a=sqrt(5)) => U(-1/sqrt(d_in), 1/sqrt(d_in))
            a = 1.0 / np.sqrt(d_in)
        self.W = param(rng.uniform(-a, a, (d_in, d_out)))
        self.b = param(np.zeros(d_out) if xavier else rng.uniform(-1 / np.sqrt(d_in), 1 / np.sqrt(d_in), d_out)) if bias else None

    def __call__(self, x):
        return ag.linear(x, self.W, self.b)


class Embedding(Module):
    def __init__(self, n, d, rng, scale=1.0):
        self.W = param(rng.normal(0.0, scale, (n, d)))

    def __call__(self, idx):
        return ag.embedding(self.W, idx)

    def bag(self, idx, w):
        return ag.embedding_bag(self.W, idx, w)


class LayerNorm(Module):
    def __init__(self, d):
        self.gamma = param(np.ones(d))
        self.beta = param(np.zeros(d))

    def __call__(self, x):
        return ag.layer_norm(x, self.gamma, self.beta)


class LSTM(Module):
    def __init__(self, d_in, d_h, rng):
        k = 1.0 / np.sqrt(d_h)
        self.W_ih = param(rng.uniform(-k, k, (d_in, 4 * d_h)))
        self.W_hh = param(rng.uniform(-k, k, (d_h, 4 * d_h)))
        self.b = param(rng.uniform(-k, k, 4 * d_h))

    def __call__(self, x):
        return ag.lstm(x, self.W_ih, self.W_hh, self.b)


class Adam:
    """Adam (Kingma & Ba) avec décroissance L2 optionnelle et écrêtage du gradient."""

    def __init__(self, params, lr=1e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=0.0, clip_norm=None):
        self.params = params
        self.lr, self.b1, self.b2, self.eps = lr, betas[0], betas[1], eps
        self.wd = weight_decay
        self.clip = clip_norm
        self.m = [np.zeros_like(p.data) for p in params]
        self.v = [np.zeros_like(p.data) for p in params]
        self.t = 0

    def zero_grad(self):
        for p in self.params:
            p.grad = None

    def step(self):
        self.t += 1
        grads = [p.grad if p.grad is not None else np.zeros_like(p.data) for p in self.params]
        if self.clip is not None:
            norm = np.sqrt(sum(float((g * g).sum()) for g in grads))
            if norm > self.clip:
                grads = [g * (self.clip / (norm + 1e-12)) for g in grads]
        bc1 = 1 - self.b1 ** self.t
        bc2 = 1 - self.b2 ** self.t
        for p, g, m, v in zip(self.params, grads, self.m, self.v):
            if self.wd:
                g = g + self.wd * p.data
            m *= self.b1
            m += (1 - self.b1) * g
            v *= self.b2
            v += (1 - self.b2) * (g * g)
            p.data -= (self.lr * (m / bc1) / (np.sqrt(v / bc2) + self.eps)).astype(DTYPE)
