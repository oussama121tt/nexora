def est_premier(n):
    if n < 2:
        return False
    premier = True
    d = 2
    while d * d <= n:
        if n % d == 0:
            premier = False
            break
        d += 1
    return premier
