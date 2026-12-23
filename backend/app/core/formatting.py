import re


def format_indian_number(amount: float) -> str:
    """Format a number using the Indian numbering system (e.g. 125000 -> 1,25,000)."""
    sign = "-" if amount < 0 else ""
    abs_val = abs(amount)
    is_whole = abs_val % 1 == 0
    if is_whole:
        int_part = str(int(round(abs_val)))
        frac_part = ""
    else:
        rounded = f"{abs_val:.2f}"
        int_part, dec_part = rounded.split(".")
        frac_part = f".{dec_part}"

    if len(int_part) <= 3:
        grouped = int_part
    else:
        last_three = int_part[-3:]
        rest = int_part[:-3]
        pairs = []
        while len(rest) > 2:
            pairs.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            pairs.append(rest)
        grouped = ",".join(reversed(pairs)) + "," + last_three

    return f"{sign}{grouped}{frac_part}"


def format_inr(amount: float) -> str:
    """Format a numeric amount in Indian Rupees with the Indian numbering system."""
    sign = "-" if amount < 0 else ""
    return f"{sign}₹{format_indian_number(abs(amount))}"


def format_inr_spoken(amount: float) -> str:
    """Format an INR amount cleanly for text-to-speech playback."""
    return f"{format_indian_number(amount)} rupees"


_INR_SYMBOL_AMOUNT_RE = re.compile(r"₹\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)")
_INR_PREFIX_AMOUNT_RE = re.compile(r"\b(?:INR|Rs\.?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)", re.IGNORECASE)


def normalize_currency_for_speech(text: str) -> str:
    """Convert INR symbols/prefixes into spoken 'rupees' for reliable TTS pronunciation."""
    spoken = _INR_SYMBOL_AMOUNT_RE.sub(r"\1 rupees", text)
    spoken = _INR_PREFIX_AMOUNT_RE.sub(r"\1 rupees", spoken)
    spoken = spoken.replace("₹", " rupees")
    return re.sub(r"\s+", " ", spoken).strip()
