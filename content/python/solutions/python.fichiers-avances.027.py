def racine_cubique_entiere(n):
    x = 0
    while x * x * x < n:
        x += 1
    if x * x * x == n:
        return x
    return None
