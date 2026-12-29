"""PDF to PowerPoint: every page becomes a slide with text that can be edited.

Pictures and simple shapes become real objects. When a page holds artwork that cannot be
rebuilt well, such as gradients, the artwork becomes one picture behind the text.
"""

import io
import math
import os
from collections import Counter

import pymupdf

import pil_stand_in
from fonts import clean_text, family, is_bold, is_replaced
from packing import count_in, finish, save
from pictures import draw, picture_bytes, placed_pictures, without_text

pil_stand_in.install()

from lxml import etree  # noqa: E402
from pptx import Presentation  # noqa: E402
from pptx.oxml import parse_xml  # noqa: E402
from pptx.util import Emu  # noqa: E402

POINT = 12700
MAX_SHAPES = 400
FILLED, STROKED = 16, 32
NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
TEXT_FLAGS = pymupdf.TEXT_PRESERVE_WHITESPACE | pymupdf.TEXT_MEDIABOX_CLIP | pymupdf.TEXT_CID_FOR_UNKNOWN_UNICODE | pymupdf.TEXT_COLLECT_STYLES


def emu(value):
    return round(value * POINT)


def escape(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def color_of(values):
    return "".join(f"{round(max(0, min(1, value)) * 255):02X}" for value in values)


# ---------- Text ----------


def text_blocks(page):
    """Paragraphs of visible text. Text that a scanner program hid behind a picture stays hidden."""
    for block in page.get_text("dict", flags=TEXT_FLAGS)["blocks"]:
        lines = []
        for line in block.get("lines", ()):
            spans = [span for span in line["spans"] if span["char_flags"] & (FILLED | STROKED) and span.get("alpha", 255) > 0]
            for span in spans:
                span["text"] = clean_text(span["text"], span["font"])
            if any(span["text"].strip() for span in spans):
                lines.append({"spans": spans, "dir": line["dir"], "box": pymupdf.Rect(line["bbox"])})
        group = []
        for line in lines:
            if group and not _belongs(group, line):
                yield group
                group = []
            group.append(line)
        if group:
            yield group


def is_scan(page):
    """Whether the page is only a picture, so nobody can edit its words."""
    if any(text_blocks(page)):
        return False
    area = page.rect.get_area()
    return any((pymupdf.Rect(picture["bbox"]) & page.rect).get_area() > area / 2 for picture in page.get_image_info())


def _size(line):
    return max(span["size"] for span in line["spans"])


def _base(line):
    return max(line["spans"], key=lambda span: len(span["text"]))["origin"][1]


def _belongs(group, line):
    before = group[-1]
    if before["dir"] != line["dir"] or line["dir"][0] < 0.99:
        return False
    if abs(_size(before) - _size(line)) > 0.15 * _size(line):
        return False
    step = _base(line) - _base(before)
    if not 0.7 * _size(line) < step < 2 * _size(line):
        # The same height means a second column, or a part that stands apart.
        return False
    if len(group) > 1 and abs(step - (_base(before) - _base(group[-2]))) > 0.2 * _size(line):
        return False
    return before["box"].x0 < line["box"].x1 and line["box"].x0 < before["box"].x1


def _run(span):
    bold = " b=\"1\"" if span["flags"] & 16 or span["char_flags"] & 8 or is_bold(span["font"]) else ""
    italic = " i=\"1\"" if span["flags"] & 2 else ""
    raised = ' baseline="30000"' if span["flags"] & 1 else ""
    name = escape(family(span["font"], span["flags"])).replace('"', "")
    size = span["size"] * (1.5 if raised else 1)
    return (
        f'<a:r><a:rPr lang="en-US" sz="{max(100, round(size * 2) * 50)}"{bold}{italic}{raised} dirty="0"><a:solidFill><a:srgbClr val="{span["color"]:06X}"/></a:solidFill>'
        f'<a:latin typeface="{name}"/><a:ea typeface="{name}"/><a:cs typeface="{name}"/></a:rPr><a:t>{escape(span["text"])}</a:t></a:r>'
    )


def _alignment(lines, box):
    if len(lines) < 2:
        return "l"
    lefts, rights = [line["box"].x0 for line in lines], [line["box"].x1 for line in lines]
    middles = [(left + right) / 2 for left, right in zip(lefts, rights)]
    # The first line of a paragraph is often moved in.
    if max(lefts) - min(lefts) < 2 or len(lefts) > 2 and max(lefts[1:]) - min(lefts[1:]) < 2:
        return "l"
    if max(middles) - min(middles) < max(2, 0.4 * _size(lines[0])):
        return "ctr"
    return "r" if max(rights) - min(rights) < 2 else "l"


def _indent(starts, box):
    rest = starts[-1] - box.x0
    first = starts[0] - box.x0 - rest
    return f' marL="{emu(rest)}" indent="{emu(first)}"' if rest > 1 or abs(first) > 1 else ""


def _wraps(before, line, box, second):
    """Whether the next word would not have fitted in the line before, so it is the same sentence.

    With another font, the words would wrap at other places. Then the lines stay as they are.
    """
    if any(is_replaced(span["font"]) for part in (before, line) for span in part["spans"]) or before["spans"][-1]["text"].endswith("-"):
        return False
    first = line["spans"][0]["text"].split(" ")[0]
    width = line["box"].width * (len(first) + 1) / max(1, sum(len(span["text"]) for span in line["spans"]))
    return before["box"].x1 + width > box.x1 - 1 and (abs(before["box"].x0 - line["box"].x0) < 2 or second and 0 < before["box"].x0 - line["box"].x0 < 40)


def text_box(lines, number):
    box = pymupdf.Rect(lines[0]["box"])
    for line in lines[1:]:
        box |= line["box"]
    size, turned = _size(lines[0]), lines[0]["dir"][0] < 0.99
    steps = [_base(line) - _base(before) for before, line in zip(lines, lines[1:])]
    spacing = sum(steps) / len(steps) if steps else size * 1.2
    align = _alignment(lines, box)
    paragraphs = []
    for index, line in enumerate(lines):
        if index and align == "l" and _wraps(lines[index - 1], line, box, len(paragraphs[-1]["starts"]) == 1):
            spans = paragraphs[-1]["spans"]
            if not spans[-1]["text"].endswith(" "):
                spans[-1]["text"] += " "
            spans += line["spans"]
            paragraphs[-1]["starts"].append(line["box"].x0)
        else:
            paragraphs.append({"spans": list(line["spans"]), "starts": [line["box"].x0]})
    wrapped = len(paragraphs) < len(lines)
    body = "".join(
        f'<a:p><a:pPr algn="{align}"{_indent(paragraph["starts"], box) if align == "l" and not turned else ""}><a:lnSpc><a:spcPts val="{round(spacing * 100)}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:buNone/></a:pPr>'
        + "".join(_run(span) for span in paragraph["spans"])
        + "</a:p>"
        for paragraph in paragraphs
    )
    dx, dy = lines[0]["dir"]
    turn = 0
    if dx > 0.99:
        x, y = box.x0, lines[0]["spans"][0]["origin"][1] - 0.8 * spacing
        width, height = box.width + (size * 0.3 if wrapped else 0), spacing * len(lines)
    else:
        # PowerPoint turns a box around its middle, so give it the size it has before turning.
        angle = math.atan2(dy, dx)
        turn = round(math.degrees(angle) % 360 * 60000)
        letters = sum(len(span["text"]) for span in lines[0]["spans"])
        height = spacing
        sine, cosine = abs(math.sin(angle)), abs(math.cos(angle))
        width = box.height if sine > 0.99 else box.width if cosine > 0.99 else max(size, (box.width - height * sine) / cosine if cosine > 0.3 else letters * size / 2)
        x, y = (box.x0 + box.x1 - width) / 2, (box.y0 + box.y1 - height) / 2
    rotation = f' rot="{turn}"' if turn else ""
    return (
        f'<p:sp {NS}><p:nvSpPr><p:cNvPr id="{number}" name="Text {number}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm{rotation}>'
        f'<a:off x="{emu(x)}" y="{emu(y)}"/><a:ext cx="{emu(max(width, 1))}" cy="{emu(max(height, 1))}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
        f'<p:txBody><a:bodyPr wrap="{"square" if wrapped else "none"}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>{body}</p:txBody></p:sp>'
    )


# ---------- Shapes and pictures ----------


def _geometry(path):
    """The outline of a shape in the drawing language of Office."""
    box = pymupdf.Rect(path["rect"])
    parts, at = [], None

    def point(value):
        return f'<a:pt x="{emu(value[0] - box.x0)}" y="{emu(value[1] - box.y0)}"/>'

    def start(value):
        if at is None or abs(at[0] - value[0]) > 0.01 or abs(at[1] - value[1]) > 0.01:
            parts.append(f"<a:moveTo>{point(value)}</a:moveTo>")

    for item in path["items"]:
        if item[0] == "l":
            start(item[1])
            parts.append(f"<a:lnTo>{point(item[2])}</a:lnTo>")
            at = item[2]
        elif item[0] == "c":
            start(item[1])
            parts.append(f"<a:cubicBezTo>{point(item[2])}{point(item[3])}{point(item[4])}</a:cubicBezTo>")
            at = item[4]
        else:
            corners = [item[1].tl, item[1].tr, item[1].br, item[1].bl] if item[0] == "re" else [item[1].ul, item[1].ur, item[1].lr, item[1].ll]
            if item[0] == "re" and item[2] < 0:
                corners.reverse()
            parts.append(f"<a:moveTo>{point(corners[0])}</a:moveTo>" + "".join(f"<a:lnTo>{point(corner)}</a:lnTo>" for corner in corners[1:]) + "<a:close/>")
            at = None
    if path.get("closePath") and at is not None:
        parts.append("<a:close/>")
    return "".join(parts)


def shape_xml(path, number):
    box = pymupdf.Rect(path["rect"])
    fill, stroke = path.get("fill"), path.get("color")

    def paint(color, opacity):
        alpha = f'<a:alpha val="{round(opacity * 100000)}"/>' if opacity is not None and opacity < 1 else ""
        return f'<a:solidFill><a:srgbClr val="{color_of(color)}">{alpha}</a:srgbClr></a:solidFill>'

    inside = paint(fill, path.get("fill_opacity")) if fill is not None else "<a:noFill/>"
    line = "<a:ln><a:noFill/></a:ln>"
    if stroke is not None:
        dashes = path.get("dashes") or ""
        dash = '<a:prstDash val="dash"/>' if any(letter.isdigit() for letter in dashes.partition("]")[0]) else ""
        line = f'<a:ln w="{emu(max(path.get("width") or 0, 0.25))}">{paint(stroke, path.get("stroke_opacity"))}{dash}</a:ln>'
    items = path["items"]
    if len(items) == 1 and items[0][0] == "re":
        form = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
    else:
        size = f'w="{emu(box.width)}" h="{emu(box.height)}"'
        form = f'<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path {size}>{_geometry(path)}</a:path></a:pathLst></a:custGeom>'
    return (
        f'<p:sp {NS}><p:nvSpPr><p:cNvPr id="{number}" name="Shape {number}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="{emu(box.x0)}" y="{emu(box.y0)}"/>'
        f'<a:ext cx="{emu(box.width)}" cy="{emu(box.height)}"/></a:xfrm>{form}{inside}{line}</p:spPr></p:sp>'
    )


def artwork(document, page):
    """Shapes and pictures in the order they were drawn, or None when there is something else."""
    log = [kind for kind, *_ in page.get_bboxlog()]
    if any(kind in ("fill-shade", "fill-imgmask") for kind in log):
        return None
    items = []
    paths = page.get_drawings()
    if len(paths) > MAX_SHAPES:
        return None
    for path in paths:
        if path["type"] == "f" and path.get("even_odd") and len(path["items"]) > 4:
            return None
        items.append((path["seqno"], "shape", path))
    places = [index for index, kind in enumerate(log) if kind == "fill-image"]
    pictures = placed_pictures(page)
    if len(places) != len(pictures):
        return None
    masks = {entry[0]: entry[1] for entry in page.get_images(full=True)}
    for place, picture in zip(places, pictures):
        a, b, c, d, _, _ = picture["transform"]
        if not picture["xref"] or abs(b) > 0.01 or abs(c) > 0.01 or a <= 0 or d <= 0:
            return None
        items.append((place, "picture", (picture["bbox"], picture["xref"], masks.get(picture["xref"], 0))))
    return sorted(items, key=lambda item: item[0])


def looks_right(items, plain, contents):
    """Draws the rebuilt artwork and compares it with the page."""
    size = plain.rect
    test = pymupdf.open()
    page = test.new_page(width=size.width, height=size.height)
    for _, kind, item in items:
        if kind == "picture":
            page.insert_image(pymupdf.Rect(item[0]), stream=contents[item[1]], keep_proportion=False)
            continue
        shape = page.new_shape()
        for part in item["items"]:
            if part[0] == "l":
                shape.draw_line(part[1], part[2])
            elif part[0] == "c":
                shape.draw_bezier(*part[1:5])
            elif part[0] == "re":
                shape.draw_rect(part[1])
            else:
                shape.draw_quad(part[1])
        shape.finish(
            color=item.get("color"), fill=item.get("fill"), width=item.get("width") or 0, closePath=bool(item.get("closePath")), even_odd=bool(item.get("even_odd")),
            stroke_opacity=1 if item.get("stroke_opacity") is None else item["stroke_opacity"], fill_opacity=1 if item.get("fill_opacity") is None else item["fill_opacity"],
        )  # fmt: skip
        shape.commit()
    zoom = pymupdf.Matrix(0.5, 0.5)
    one, two = (part.get_pixmap(matrix=zoom, colorspace=pymupdf.csGRAY) for part in (plain, page))
    if (one.width, one.height) != (two.width, two.height):
        return False
    wrong = sum(1 for a, b in zip(one.samples, two.samples) if abs(a - b) > 40)
    return wrong < 0.004 * one.width * one.height


# ---------- Slides ----------


def fitted(document, number, width, height):
    """The page in the size of the slides. All slides of one file share one size, so other pages are made larger or smaller."""
    page = document[number]
    if page.rotation:
        page.remove_rotation()
    if abs(page.rect.width - width) < 1 and abs(page.rect.height - height) < 1:
        return document, number
    other = pymupdf.open()
    other.new_page(width=width, height=height).show_pdf_page(pymupdf.Rect(0, 0, width, height), document, number)
    return other, 0


def add_slide(show, document, number):
    """Adds one page. Returns True when its artwork became one picture."""
    slide = show.slides.add_slide(show.slide_layouts[6])
    kept = len(slide.shapes._spTree)
    try:
        flat = fill_slide(slide, document, number)
        finish(slide.part)
        return flat
    except MemoryError:
        raise
    except Exception:
        # One strange page must not stop the whole file.
        tree = slide.shapes._spTree
        for shape in list(tree)[kept:]:
            tree.remove(shape)
        page = document[number]
        slide.shapes.add_picture(io.BytesIO(draw(page)), 0, 0, Emu(emu(page.rect.width)), Emu(emu(page.rect.height)))
        finish(slide.part)
        return True


def fill_slide(slide, document, number):
    tree = slide.shapes._spTree
    page = document[number]
    pages = without_text(document, number)
    plain = pages[0]
    blocks = [block for block in text_blocks(page)]
    letters = "".join(span["text"] for block in blocks for line in block for span in line["spans"])
    if letters.count("\ufffd") > 0.1 * len(letters):
        # Nobody can tell which letters these are, so a picture of the page is the best there is.
        blocks, plain = [], page
    items = artwork(pages, plain) if blocks or plain is not page else None
    contents = {}
    if items:
        for _, kind, item in items:
            if kind == "picture" and item[1] not in contents:
                contents[item[1]] = picture_bytes(pages, item[1], item[2])
        if any(content is None for content in contents.values()) or not looks_right(items, plain, contents):
            items = None
    empty = items is not None and not items
    if items is None:
        data = draw(plain)
        slide.shapes.add_picture(io.BytesIO(data), 0, 0, Emu(emu(page.rect.width)), Emu(emu(page.rect.height)))
    elif not empty:
        for index, (_, kind, item) in enumerate(items):
            if kind == "picture":
                box = pymupdf.Rect(item[0])
                slide.shapes.add_picture(io.BytesIO(contents[item[1]]), emu(box.x0), emu(box.y0), emu(box.width), emu(box.height))
            else:
                tree.append(parse_xml(shape_xml(item, 1000 + index)))
    for index, block in enumerate(blocks):
        tree.append(parse_xml(text_box(block, 3000 + index)))
    return items is None


def convert(document, target, report):
    count = len(document)
    sizes = Counter((round(page.rect.width, 1), round(page.rect.height, 1)) for page in document)
    show = Presentation()
    width, height = sizes.most_common(1)[0][0]
    show.slide_width, show.slide_height = Emu(emu(width)), Emu(emu(height))
    pictures, scans = 0, []
    for number in range(count):
        if is_scan(document[number]):
            scans.append(number + 1)
        pictures += add_slide(show, *fitted(document, number, width, height))
        report(95 * (number + 1) / count)
    save(show, target, os.path.getsize(document.name))
    if count_in(target, "ppt/slides/slide", "{http://schemas.openxmlformats.org/presentationml/2006/main}sld") != count:
        return {"problem": "incomplete-result"}
    return {"pages": count, "flat": pictures, "scans": scans}
