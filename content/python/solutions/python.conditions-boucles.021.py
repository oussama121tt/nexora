def compter_voyelles(texte):
    n = 0
    for c in texte:
        if c in "aeiouy":
            n += 1
    return n
