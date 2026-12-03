class Vecteur:
    def __init__(self, x, y):
        self.x = x
        self.y = y

    def __add__(self, autre):
        return Vecteur(self.x + autre.x, self.y + autre.y)


def somme_vecteurs(a, b):
    v = Vecteur(*a) + Vecteur(*b)
    return [v.x, v.y]
