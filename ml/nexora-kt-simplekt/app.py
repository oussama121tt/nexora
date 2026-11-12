"""Interface de test du modèle de Knowledge Tracing de NEXORA (simpleKT calibré).

Lancement :   python app.py            puis ouvrir http://localhost:8765
Options :     python app.py --port 9000 --no-browser

Aucune dépendance en dehors de NumPy : le serveur utilise la bibliothèque
standard de Python et ne fonctionne qu'en local (127.0.0.1).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)

from kt.tracer import Tracer  # noqa: E402

# KT.4b : modèle choisi par KT_MODEL_DIR (défaut model-gi-v1 ; KT_MODEL_DIR=model pour l'ancien modèle ASSISTments).
MODEL_NAME = os.environ.get("KT_MODEL_DIR", "model-gi-v1")
MODEL_DIR = MODEL_NAME if os.path.isabs(MODEL_NAME) else os.path.join(ROOT, MODEL_NAME)


def load_json(name):
    with open(os.path.join(MODEL_DIR, name), encoding="utf-8") as f:
        return json.load(f)


print("Chargement du modèle…", flush=True)
TRACER = Tracer(MODEL_DIR)
LOCK = threading.Lock()  # calcul court (~15 ms) : on sérialise par simplicité
SKILLS = load_json("skills.json")
QUESTIONS = load_json("questions.json")
EXAMPLES = load_json("examples.json")
CARD = load_json("model_card.json")
BY_KC = {}
for qid, q in QUESTIONS.items():
    for k in q["k"]:
        BY_KC.setdefault(k, []).append({"id": qid, "kcs": q["k"], "n": q["n"], "rate": q["r"]})
for lst in BY_KC.values():
    lst.sort(key=lambda q: -q["n"])


def clean_history(h):
    out = []
    for it in h or []:
        kcs = [str(k) for k in it.get("kcs", []) if str(k) in TRACER.kc_id]
        if kcs:
            out.append({"question": str(it.get("question", "")), "kcs": kcs, "correct": 1 if it.get("correct") else 0})
    return out[-1000:]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path in ("/", "/index.html"):
            with open(os.path.join(ROOT, "web", "index.html"), "rb") as f:
                return self._send(200, f.read(), "text/html; charset=utf-8")
        if url.path == "/nexora_logo.png":
            with open(os.path.join(ROOT, "web", "nexora_logo.png"), "rb") as f:
                return self._send(200, f.read(), "image/png")
        if url.path == "/api/meta":
            return self._send(200, {"card": CARD, "skills": SKILLS,
                                    "examples": [{"id": e["id"], "label": e["label"], "n": len(e["history"])} for e in EXAMPLES]})
        if url.path == "/api/questions":
            kc = parse_qs(url.query).get("kc", [""])[0]
            return self._send(200, BY_KC.get(kc, [])[:300])
        if url.path == "/api/example":
            eid = parse_qs(url.query).get("id", [""])[0]
            ex = next((e for e in EXAMPLES if e["id"] == eid), None)
            return self._send(200 if ex else 404, ex or {"error": "exemple inconnu"})
        return self._send(404, {"error": "introuvable"})

    def do_POST(self):
        if urlparse(self.path).path != "/api/state":
            return self._send(404, {"error": "introuvable"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
            req = json.loads(self.rfile.read(n) or b"{}")
            hist = clean_history(req.get("history"))
            cand = req.get("candidate")
            t0 = time.time()
            with LOCK:
                out = TRACER.state(hist, cand, with_trace=bool(req.get("trace", True)))
            out["ms"] = round((time.time() - t0) * 1000, 1)
            return self._send(200, out)
        except Exception as e:  # réponse lisible plutôt qu'une page d'erreur
            return self._send(400, {"error": str(e)})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://localhost:{args.port}"
    print(f"Interface prête : {url}   (Ctrl+C pour arrêter)", flush=True)
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt.")


if __name__ == "__main__":
    main()
