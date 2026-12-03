def prix_ttc(prix_ht, taux=0.19):
    return round(prix_ht * (1 + taux), 2)
