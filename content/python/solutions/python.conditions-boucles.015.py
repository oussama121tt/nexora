def type_triangle(a, b, c):
    if a <= 0 or b <= 0 or c <= 0 or a >= b + c or b >= a + c or c >= a + b:
        return "invalide"
    else:
        if a == b == c:
            return "équilatéral"
        elif a == b or b == c or a == c:
            return "isocèle"
        else:
            return "quelconque"
