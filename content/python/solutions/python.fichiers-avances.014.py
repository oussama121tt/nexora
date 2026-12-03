def moyenne_csv(contenu):
    lignes = [l for l in contenu.strip().split("\n")[1:] if l.strip()]
    if not lignes:
        return None
    notes = [float(l.split(";")[1]) for l in lignes]
    return round(sum(notes) / len(notes), 2)
