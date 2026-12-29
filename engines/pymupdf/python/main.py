"""The one door into this folder. The app calls convert() once in every worker."""

import json

import pymupdf

# Files with small faults make MuPDF talk a lot. The app reports real problems itself.
pymupdf.TOOLS.mupdf_display_errors(False)
pymupdf.TOOLS.mupdf_display_warnings(False)


def _open(source, password):
    try:
        document = pymupdf.open(source, filetype="pdf")
        if document.needs_pass and not document.authenticate(password or ""):
            return None, "wrong-password"
        return (document, None) if len(document) else (None, "damaged")
    except Exception as error:
        if "alloc" in str(error):
            raise
        return None, "damaged"


def convert(kind, source, target, password, one_sheet, report):
    """Writes a new file. Returns what is known about it as JSON, or {"problem": code}."""
    document, problem = _open(source, password)
    if problem:
        return json.dumps({"problem": problem})

    def done(percent):
        # MuPDF keeps pictures and fonts for later, but the next page rarely needs them.
        pymupdf.TOOLS.store_shrink(100)
        report(percent)

    # Every converter needs other packages, and only those are loaded.
    try:
        if kind == "to-word":
            import to_word

            found = to_word.convert(document, target, done)
        elif kind == "to-powerpoint":
            import to_powerpoint

            found = to_powerpoint.convert(document, target, done)
        elif kind == "to-excel":
            import to_excel

            found = to_excel.convert(document, target, one_sheet, done)
        else:
            import to_markdown

            found = to_markdown.convert(document, target, done)
    except MemoryError:
        found = {"problem": "out-of-memory"}
    return json.dumps(found)
