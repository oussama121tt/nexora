def moyenne(*notes):
    if len(notes) == 0:
        return None
    return sum(notes) / len(notes)
