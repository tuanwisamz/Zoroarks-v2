"""Turns the names of fonts inside a PDF into names that Office programs know."""

import re

# Fonts that hardly any computer has, but that look like one that most have.
LOOKALIKES = [
    (r"^(nimbusrom|timesnewroman|times|cmr|cmbx|cmti|cmsl|cmcsc|cmmi|cmu|sfrm|sfbx|sfti|lmroman|stix|termes|texgyretermes|liberationserif|tinos)", "Times New Roman"),
    (r"^(nimbussan|helvetica|arial|liberationsans|arimo|cmss|lmsans|texgyreheros|sfss)", "Arial"),
    (r"^(nimbusmon|courier|liberationmono|cousine|cmtt|lmmono|sftt)", "Courier New"),
    (r"^(cmsy|cmex|msam|msbm|lmmath|cambriamath)", "Cambria Math"),
    (r"^carlito", "Calibri"),
    (r"^caladea", "Cambria"),
]
STYLE = re.compile(r"(bold|italic|oblique|regular|roman|medium|semibold|black|light|book|heavy|condensed|narrow|psmt|ps|mt|it|bd|bolditalic|ital|medi|regu|identity-h)+$", re.I)
SERIF, MONO = 4, 8

# Bullets in the fonts Symbol and Wingdings have no meaning outside these fonts.
SYMBOLS = {
    0xF0B7: "•", 0xF0A7: "▪", 0xF0A8: "◦", 0xF06F: "◦", 0xF0D8: "➢", 0xF0FC: "✓", 0xF0E0: "→", 0xF0B0: "°", 0xF0B1: "±", 0xF0B4: "×",
    0xF06E: "▪", 0xF071: "❑", 0xF076: "❖", 0xF06C: "●", 0xF0A3: "≤", 0xF0B3: "≥", 0xF0AE: "→", 0xF02D: "−", 0xF0BE: "—", 0xF0A5: "∞",
    0xF8EB: "⎛", 0xF8EC: "⎜", 0xF8ED: "⎝", 0xF8EE: "⎡", 0xF8EF: "⎢", 0xF8F0: "⎣", 0xF8F1: "⎧", 0xF8F2: "⎨", 0xF8F3: "⎩", 0xF8F4: "⎪",
    0xF8F6: "⎞", 0xF8F7: "⎟", 0xF8F8: "⎠", 0xF8F9: "⎤", 0xF8FA: "⎥", 0xF8FB: "⎦", 0xF8FC: "⎫", 0xF8FD: "⎬", 0xF8FE: "⎭",
}  # fmt: skip

# In this font the ordinary letters are symbols. PDF forms use it for ticks.
DINGBATS = {"3": "✓", "4": "✔", "5": "✕", "6": "✖", "7": "✗", "8": "✘", "H": "★", "l": "●", "m": "❍", "n": "■", "o": "❏", "q": "❑", "s": "▲", "t": "▼", "u": "◆", "v": "❖"}


def clean_text(text, font=""):
    """Replaces what only one font understands, and drops what a file must not contain."""
    if "dingbat" in font.lower() or font == "ZaDb":
        text = "".join(DINGBATS.get(letter, letter) for letter in text)
    text = "".join(SYMBOLS.get(ord(letter), letter) for letter in text)
    return "".join(letter for letter in text if (letter >= " " or letter in "\n\t") and not "\ue000" <= letter <= "\uf8ff" and letter not in "\ufffe\uffff")


def is_symbol(name):
    return re.match(r"^(?:[A-Z]{6}\+)?(symbol|wingdings|webdings|zapfdingbats)", name, re.I) is not None


def is_bold(name):
    """Some programs only say so in the name of the font."""
    return re.search(r"(bold|black|blk|heavy|demi|dem$|bd|cmbx|sfbx|medi)", name, re.I) is not None


def is_replaced(name):
    """Whether Office will show another font, whose letters are a little wider or narrower."""
    base = re.sub(r"^[A-Z]{6}\+", "", name).lower()
    return any(re.match(pattern, re.sub(r"[\s_-]", "", base)) for pattern, _ in LOOKALIKES) and not re.match(r"(times ?new ?roman|arial|courier ?new|cambria)", base)


def stand_in(name, flags):
    """The font to use when the computer does not have this one."""
    if flags & MONO or re.search(r"(mono|consol|courier|typewriter)", name, re.I):
        return "Courier New"
    if re.search(r"(sans|gothic|grotesk|roboto|lato|verdana|tahoma|segoe|frutiger|myriad|univers|futura|calibri|poppins|montserrat|inter)", name, re.I):
        return "Arial"
    return "Times New Roman" if flags & SERIF else "Arial"


def family(name, flags=0):
    base = re.sub(r"^[A-Z]{6}\+", "", name)
    base = re.split(r"[,]|-(?=[A-Za-z]*$)", base)[0].strip()
    short = re.sub(r"[\s_-]", "", base).lower()
    for pattern, office in LOOKALIKES:
        if re.match(pattern, short):
            return office
    general = stand_in(name, flags)
    if is_symbol(name) or not base or re.match(r"^(F\d+|T\d+|Type3|TT\d+|C\d_\d+|unnamed|g_d\d+)", base, re.I):
        return general
    # "OpenSansSemiBold" becomes "Open Sans".
    base = re.sub(STYLE, "", base) or base
    if " " not in base:
        base = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", base)
    return base.strip()
