def paires_somme(nombres, cible):
    n = 0
    for i in range(len(nombres)):
        for j in range(i + 1, len(nombres)):
            if nombres[i] + nombres[j] == cible:
                n += 1
    return n
