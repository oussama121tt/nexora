def en_entier(texte):
    try:
        return int(texte)
    except ValueError:
        return None
