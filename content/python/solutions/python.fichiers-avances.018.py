def premiers(elements, n):
    it = iter(elements)
    resultat = []
    for _ in range(n):
        try:
            resultat.append(next(it))
        except StopIteration:
            break
    return resultat
