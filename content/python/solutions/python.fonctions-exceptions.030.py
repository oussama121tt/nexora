def somme_carres_pairs(nombres):
    def est_pair(n):
        return n % 2 == 0
    total = 0
    for n in nombres:
        if est_pair(n):
            total += n * n
    return total
