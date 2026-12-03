def fibonacci():
    a, b = 0, 1
    while True:
        yield a
        a, b = b, a + b


def debut_fibonacci(n):
    g = fibonacci()
    return [next(g) for _ in range(n)]
