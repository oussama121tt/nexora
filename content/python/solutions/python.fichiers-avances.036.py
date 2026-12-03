def racine_sure(x):
    if isinstance(x, bool) or not isinstance(x, (int, float)):
        return None
    if x < 0:
        return None
    return round(x ** 0.5, 3)
