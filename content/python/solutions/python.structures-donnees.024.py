class Personne:
    def __init__(self, nom):
        self.nom = nom

    def presentation(self):
        return f"Je suis {self.nom}"


class Etudiant(Personne):
    def __init__(self, nom, filiere):
        super().__init__(nom)
        self.filiere = filiere

    def presentation(self):
        return super().presentation() + f", étudiant en {self.filiere}"


def presenter(nom, filiere):
    return Etudiant(nom, filiere).presentation()
