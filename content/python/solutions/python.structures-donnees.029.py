def recherche_dichotomique(liste, x):
    debut, fin = 0, len(liste) - 1
    while debut <= fin:
        milieu = (debut + fin) // 2
        if liste[milieu] == x:
            return milieu
        elif liste[milieu] < x:
            debut = milieu + 1
        else:
            fin = milieu - 1
    return -1
