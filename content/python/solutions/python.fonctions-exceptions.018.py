def trier_par_note(etudiants):
    tries = sorted(etudiants, key=lambda e: e[1], reverse=True)
    return [e[0] for e in tries]
