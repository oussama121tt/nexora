def jour_type(jour):
    match jour:
        case "samedi" | "dimanche":
            return "week-end"
        case "lundi" | "mardi" | "mercredi" | "jeudi" | "vendredi":
            return "semaine"
        case _:
            return "inconnu"
