def premier_negatif(nombres):
    trouve = None
    for n in nombres:
        if n < 0:
            trouve = n
            break
    return trouve
