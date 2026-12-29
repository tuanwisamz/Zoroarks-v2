"""Pictures out of a PDF, ready for an Office file."""

import pymupdf


def placed_pictures(page):
    """Where the pictures of a page are, each with the number of its object, or 0 when it has none.

    MuPDF finds the numbers by unpacking every picture twice, which is slow for large photos.
    There, the size mostly tells which picture it is.
    """
    pictures = page.get_image_info()
    if sum(picture["width"] * picture["height"] for picture in pictures) < 1_000_000:
        return page.get_image_info(xrefs=True)
    numbers = {}
    for entry in page.get_images(full=True):
        numbers.setdefault(entry[2:4], set()).add(entry[0])
    if any(len(numbers.get((picture["width"], picture["height"]), ())) != 1 for picture in pictures):
        return page.get_image_info(xrefs=True)
    return [{**picture, "xref": min(numbers[picture["width"], picture["height"]])} for picture in pictures]


def picture_bytes(document, xref, mask):
    """The picture as JPG or PNG, with its see-through parts."""
    found = document.extract_image(xref)
    if not mask and found and found["ext"] == "jpeg" and found["colorspace"] in (1, 3):
        return found["image"]
    picture = pymupdf.Pixmap(document, xref)
    if picture.colorspace is None:
        return None
    if picture.colorspace.n != 3:
        picture = pymupdf.Pixmap(pymupdf.csRGB, picture)
    if mask:
        cover = pymupdf.Pixmap(document, mask)
        if picture.alpha:
            picture = pymupdf.Pixmap(picture, 0)
        if (cover.width, cover.height) != (picture.width, picture.height):
            # Both parts must have the same size.
            cover = pymupdf.Pixmap(cover, picture.width, picture.height, None)
        picture = pymupdf.Pixmap(picture, cover)
    return picture.tobytes("png")


def without_text(document, number):
    """A copy of one page that has lost its text, but nothing else."""
    copy = pymupdf.open()
    copy.insert_pdf(document, from_page=number, to_page=number, annots=True)
    page = copy[0]
    page.add_redact_annot(page.rect, fill=False)
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE, text=pymupdf.PDF_REDACT_TEXT_REMOVE)
    return copy


def draw(page, clip=None, longest=2600):
    """A sharp picture of a page or a part of it. JPG only when that is much smaller."""
    area = pymupdf.Rect(clip) if clip else page.rect
    zoom = min(3, longest / max(area.width, area.height, 1))
    picture = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip)
    drawn = picture.tobytes("png")
    if len(drawn) < 60_000:
        return drawn
    photo = picture.tobytes("jpeg", jpg_quality=90)
    return photo if len(photo) < 0.7 * len(drawn) else drawn
