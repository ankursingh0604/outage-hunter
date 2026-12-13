from datetime import date


def next_renewal(start: date) -> date:
    """Annual plans renew on the same day next year."""
    return start.replace(year=start.year + 1)
