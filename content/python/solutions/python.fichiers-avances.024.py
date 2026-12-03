def compter(f):
    def enveloppe(*args, **kwargs):
        enveloppe.appels += 1
        return f(*args, **kwargs)
    enveloppe.appels = 0
    return enveloppe


def nombre_appels(n):
    @compter
    def saluer():
        return "bonjour"
    for _ in range(n):
        saluer()
    return saluer.appels
