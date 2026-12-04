"""Canonical account contact values shared by all registration paths."""

import re
import unicodedata

from apps.core.errors import ApiError


def normalize_phone(phone: str) -> str:
    digits = "".join(str(unicodedata.decimal(char)) if char.isdecimal() else char for char in phone)
    compact = re.sub(r"[\s\-()]", "", digits.strip())
    if compact.startswith("0098") and len(compact) == 14:
        compact = "0" + compact[4:]
    elif compact.startswith("+98") and len(compact) == 13:
        compact = "0" + compact[3:]
    elif compact.startswith("98") and len(compact) == 12:
        compact = "0" + compact[2:]
    elif compact.startswith("9") and len(compact) == 10:
        compact = "0" + compact
    if not re.fullmatch(r"\+?[0-9]{10,15}", compact):
        raise ApiError("شماره تلفن باید بین ۱۰ تا ۱۵ رقم باشد.")
    return compact


def phone_aliases(phone: str) -> tuple[str, ...]:
    """Include ASCII formats accepted before canonical account normalization."""
    canonical = normalize_phone(phone)
    if re.fullmatch(r"09[0-9]{9}", canonical):
        national = canonical[1:]
        return (canonical, f"+98{national}", f"98{national}", f"0098{national}")
    return (canonical,)
