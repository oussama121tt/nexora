def element(liste, indice):
    try:
        return liste[indice]
    except IndexError:
        return "indice hors limites"
    except TypeError:
        return "indice invalide"
