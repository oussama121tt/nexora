def moyenne_valide(notes):
    somme = 0
    nombre = 0
    for n in notes:
        if n < 0 or n > 20:
            continue
        somme += n
        nombre += 1
    if nombre == 0:
        return None
    return somme / nombre
