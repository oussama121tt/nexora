def frequences(mots):
    d = {}
    for m in mots:
        d[m] = d.get(m, 0) + 1
    return d
