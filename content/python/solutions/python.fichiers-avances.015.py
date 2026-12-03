def mot_le_plus_frequent(contenu):
    compte = {}
    for mot in contenu.lower().split():
        compte[mot] = compte.get(mot, 0) + 1
    if not compte:
        return None
    return min(compte, key=lambda m: (-compte[m], m))
