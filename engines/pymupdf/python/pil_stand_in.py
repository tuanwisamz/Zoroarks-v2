"""python-pptx only asks Pillow for the type and size of a picture. This answers without Pillow."""

import sys
import types

from pymupdf import mupdf


class _Picture:
    def __init__(self, data):
        self.format = "PNG" if data.startswith(b"\x89PNG") else "JPEG"
        # Reads only the start of the file. Unpacking a photo takes most of a second.
        picture = mupdf.fz_new_image_from_buffer(mupdf.fz_new_buffer_from_copied_data(data))
        self.size, self.info = (picture.w(), picture.h()), {"dpi": (72, 72)}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def install():
    image = types.ModuleType("PIL.Image")
    image.open = lambda stream: _Picture(stream.read())
    font = types.ModuleType("PIL.ImageFont")
    pil = types.ModuleType("PIL")
    pil.Image, pil.ImageFont = image, font
    # Only needed for charts, which this app never writes.
    writer = types.ModuleType("xlsxwriter")
    writer.Workbook = None
    sys.modules.update({"PIL": pil, "PIL.Image": image, "PIL.ImageFont": font, "xlsxwriter": writer})
