def nombre_chiffres(n):
    chiffres = 1
    while n >= 10:
        n = n // 10
        chiffres += 1
    return chiffres
