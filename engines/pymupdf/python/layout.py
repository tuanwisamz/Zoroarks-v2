"""Reads how a page is built: its paragraphs, columns, tables, boxes and figures, from top to bottom."""

import re
from dataclasses import dataclass, field
from statistics import median

import pymupdf

from fonts import clean_text, is_bold
from pictures import placed_pictures
from tables import LINE_WIDTH, find_tables, text_of, turn_page

FLAGS = pymupdf.TEXT_PRESERVE_WHITESPACE | pymupdf.TEXT_MEDIABOX_CLIP | pymupdf.TEXT_CID_FOR_UNKNOWN_UNICODE | pymupdf.TEXT_COLLECT_STYLES
VISIBLE = 16 | 32
BULLET = re.compile(r"^([•◦▪‣·●○■□➢✓❑❖*]|[-–—]|\(?(?:\d{1,3}|[a-zA-Z]|[ivxIVX]{1,4})[.)]|\d+(?:\.\d+)+\.?|\d{1,2}[a-z]?)(\s+)(?=\S)")
LEADER = re.compile(r"(?:\.\s?){5,}")
STACKED = set("⎡⎢⎣⎤⎥⎦⎧⎨⎩⎪⎫⎬⎭⎛⎜⎝⎞⎟⎠")
MARKS = "•◦▪‣●○■□➢✓❑❖"


@dataclass(eq=False)
class Span:
    letters: list  # (letter, left, right)
    font: str
    size: float
    flags: int
    bold: bool
    italic: bool
    color: int
    base: float
    place: int = 0  # 1 is raised, -1 is lowered.
    underlined: bool = False
    link: str = ""
    marker: str = ""  # The color of a highlighter, such as "FFFF00".
    picture: tuple | None = None  # The place of a small formula that is shown as a picture.

    @property
    def text(self):
        return "".join(letter for letter, _, _ in self.letters)


@dataclass(eq=False)
class Line:
    spans: list
    kind: str = "line"
    hang: float | None = None  # Where the text after a bullet starts.
    block: int = -1  # Lines of one block were written together.

    def __post_init__(self):
        self.measure()

    def measure(self):
        main = max(self.spans, key=lambda span: len(span.text.strip()))
        self.size, self.base = main.size, main.base
        for span in self.spans:
            if span is not main and not span.picture and span.size < 0.86 * main.size:
                shift = main.base - span.base
                span.place = 1 if shift > 0.15 * main.size else -1 if shift < -0.06 * main.size else 0
        seen = [letter for span in self.spans for letter in span.letters if letter[0].strip()]
        self.x0, self.x1 = min(letter[1] for letter in seen), max(letter[2] for letter in seen)
        # The part of the line that letters really fill. Lines that follow each other do not touch.
        self.y0, self.y1 = self.base - 0.7 * self.size, self.base + 0.15 * self.size
        self.text = "".join(span.text for span in self.spans)
        self.length = len(self.text.replace(" ", ""))
        self.tallest = max((span.size for span in self.spans if span.text.strip() and not span.place), default=self.size)

    @property
    def box(self):
        return self.x0, self.y0, self.x1, self.y1


@dataclass(eq=False)
class Part:
    """Anything on a page that is not a line of text."""

    kind: str
    x0: float
    y0: float
    x1: float
    y1: float
    fill: tuple | None = None
    color: tuple | None = None
    width: float = 0
    inside: list = field(default_factory=list)
    table: object = None
    picture: int = 0
    mask: int = 0
    formula: bool = False

    @property
    def box(self):
        return self.x0, self.y0, self.x1, self.y1


@dataclass(eq=False)
class Page:
    width: float
    height: float
    flow: list = field(default_factory=list)  # What is read from top to bottom.
    left: float = 0
    right: float = 0
    turned: list = field(default_factory=list)  # Text that runs in another direction.
    behind: list = field(default_factory=list)  # Artwork behind the text.
    strokes: list = field(default_factory=list)  # Lines at a fixed place.
    pictured: int = 0  # How many letters are only visible in a picture.
    letters: int = 0
    tangled: bool = False  # Too much lies on top of each other to read it in order.
    scanned: bool = False  # The words come from a scanner program.


# ---------- Reading ----------


def _is_visible(span):
    return bool(span["char_flags"] & VISIBLE) and span.get("alpha", 255) > 0


def has_scanned_text(page):
    """Whether a scanner program put its words invisibly behind a picture of the page."""
    letters = {True: 0, False: 0}
    for block in text_of(page, "dict", FLAGS)["blocks"]:
        for line in block.get("lines", ()):
            for span in line["spans"]:
                letters[_is_visible(span)] += len(span["text"].strip())
    if letters[False] <= 5 * letters[True]:
        return False
    return any(_covers(page, picture["bbox"]) for picture in page.get_image_info())


def _covers(page, box):
    area = pymupdf.Rect(box) & page.rect
    return not area.is_empty and area.get_area() > 0.5 * page.rect.get_area()


def read_lines(page):
    level, turned = [], []
    scanned = has_scanned_text(page)
    for block in text_of(page, "rawdict", FLAGS)["blocks"]:
        for line in block.get("lines", ()):
            spans = []
            for span in line["spans"]:
                if not scanned and not _is_visible(span):
                    continue
                letters = [(clean_text(char["c"], span["font"]), char["bbox"][0], char["bbox"][2]) for char in span["chars"]]
                letters = [(" " if letter[0].isspace() else letter[0], letter[1], letter[2]) for letter in letters if letter[0]]
                if letters:
                    bold = bool(span["flags"] & 16 or span["char_flags"] & 8 or is_bold(span["font"]))
                    spans.append(Span(letters, span["font"], span["size"], span["flags"], bold, bool(span["flags"] & 2), span["color"], span["origin"][1] if "origin" in span else span["chars"][0]["origin"][1]))
            if not any(span.text.strip() for span in spans):
                continue
            if line["dir"][0] > 0.99:
                level += [Line(part, block=block["number"]) for part in _cut(spans, _wide_gaps(spans))]
            else:
                turned.append((Line(spans), line["dir"], line["bbox"]))
    return level, turned


def _wide_gaps(spans):
    """Places where so much room is left that two texts only happen to stand on the same line."""
    size = max(span.size for span in spans)
    seen = [letter for span in spans for letter in span.letters if letter[0].strip()]
    return [(before[2] + after[1]) / 2 for before, after in zip(seen, seen[1:]) if after[1] - before[2] > 2 * size]


def _cut(spans, places):
    """Cuts a line at these places, and leaves out blanks at the ends."""
    if not places:
        return [_trim(spans)]
    parts = [[] for _ in range(len(places) + 1)]
    for span in spans:
        held = {}
        for letter in span.letters:
            middle = (letter[1] + letter[2]) / 2
            held.setdefault(sum(1 for place in places if middle > place), []).append(letter)
        for index, letters in held.items():
            parts[index].append(_like(span, letters))
    return [_trim(part) for part in parts if any(span.text.strip() for span in part)]


def _like(span, letters):
    return Span(letters, span.font, span.size, span.flags, span.bold, span.italic, span.color, span.base, span.place, span.underlined, span.link, span.marker)


def _trim(spans):
    spans = [_like(span, list(span.letters)) for span in spans]
    while spans and not spans[0].text.strip():
        spans.pop(0)
    while spans and not spans[-1].text.strip():
        spans.pop()
    while spans[0].letters[0][0] == " ":
        spans[0].letters.pop(0)
    while spans[-1].letters[-1][0] == " ":
        spans[-1].letters.pop()
    return spans


def _join_neighbours(lines):
    """Joins parts of one line that the PDF holds separately."""
    joined = []
    for line in sorted(lines, key=lambda line: line.x0):
        for other in reversed(joined):
            size = max(other.size, line.size)
            gap = line.x0 - other.x1
            height = min(other.y1, line.y1) - max(other.y0, line.y0)
            together = line.block == other.block and abs(line.base - other.base) < 0.05 * size and other.length + line.length > 12
            close = 3.5 if _is_bullet(other.text) and line.text[0].isalpha() else 1.15 if together else 0.55
            if height > 0.45 * min(other.y1 - other.y0, line.y1 - line.y0) and -0.35 * size < gap < close * size:
                if gap > 0.12 * size and other.spans[-1].letters[-1][0] != " ":
                    other.spans[-1].letters.append((" ", other.x1, line.x0))
                other.spans += line.spans
                other.measure()
                break
        else:
            joined.append(line)
    return joined


def _is_bullet(text):
    found = BULLET.match(text + " x")
    return found is not None and found.end() == len(text) + 1


def _mark_bullet(line):
    """Puts a tab after a bullet or number, so that text which wraps lines up with the text above."""
    found = BULLET.match(line.text)
    if not found:
        return
    if not any(letter.isalpha() for letter in line.text[found.end() :]):
        return
    letters = [(span, index) for span in line.spans for index in range(len(span.letters))]
    end, start = len(found.group(1)), found.end()
    first = letters[start][0].letters[letters[start][1]]
    last = letters[end - 1][0].letters[letters[end - 1][1]]
    if found.group(1) not in MARKS and first[1] - last[2] < 0.45 * line.size:
        return
    owner, at = letters[end - 1]
    drop = {(id(span), index) for span, index in letters[end:start]}
    for span in line.spans:
        kept = []
        for index, letter in enumerate(span.letters):
            if (id(span), index) not in drop:
                kept.append(letter)
            if span is owner and index == at:
                kept.append(("\t", last[2], first[1]))
        span.letters = kept
    line.spans = [span for span in line.spans if span.letters]
    line.hang = first[1]
    line.text = "".join(span.text for span in line.spans)


def read_drawings(page):
    """Sorts what is drawn into lines, rectangles and everything else."""
    lines, boxes, art = [], [], []

    def line(x0, y0, x1, y1, color, width):
        lines.append(Part("rule", min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1), color=color, width=width))

    def box(rect, fill, color, width):
        x0, y0, x1, y1 = min(rect[0], rect[2]), min(rect[1], rect[3]), max(rect[0], rect[2]), max(rect[1], rect[3])
        if color is None and (x1 - x0 <= LINE_WIDTH or y1 - y0 <= LINE_WIDTH):
            if y1 - y0 <= x1 - x0:
                line(x0, (y0 + y1) / 2, x1, (y0 + y1) / 2, fill, y1 - y0)
            else:
                line((x0 + x1) / 2, y0, (x0 + x1) / 2, y1, fill, x1 - x0)
        else:
            boxes.append(Part("box", x0, y0, x1, y1, fill=fill, color=color, width=width))

    # Their ends are round, and stick out.
    highlights = [rect + (-rect.height / 2, -2, rect.height / 2, 2) for rect, _ in _highlights(page)]
    for path in page.get_cdrawings():
        if highlights and path.get("fill") and any(rect.contains(path["rect"]) for rect in highlights):
            continue
        if not page.rect.intersects(pymupdf.Rect(path["rect"]) + (-1, -1, 1, 1)):
            continue
        fill, color = path.get("fill"), path.get("color")
        fill = None if fill is None else tuple(fill)
        color = None if color is None else tuple(color)
        width = path.get("width") or 0.5
        if fill is None and color is None or path.get("fill_opacity") == 0 and color is None:
            continue
        items = path["items"]
        if all(item[0] == "re" for item in items):
            for item in items:
                box(item[1], fill, color, width)
        elif color is not None and _is_rectangle(path):
            box(path["rect"], fill, color, width)
        elif color is not None and fill is None and all(item[0] == "l" and (abs(item[1][0] - item[2][0]) < 0.5 or abs(item[1][1] - item[2][1]) < 0.5) for item in items):
            for item in items:
                line(*item[1], *item[2], color, width)
        elif color is None and min(path["rect"][2] - path["rect"][0], path["rect"][3] - path["rect"][1]) <= LINE_WIDTH and all(item[0] == "l" for item in items):
            box(path["rect"], fill, None, 0)
        elif fill is None or color is not None or min(fill) < 0.97:
            art.append(Part("art", *path["rect"], fill=fill, color=color))
    for kind, rect, *_ in page.get_bboxlog():
        if kind in ("fill-shade", "fill-imgmask"):
            art.append(Part("art", *rect))
    return lines, boxes, art


def _is_rectangle(path):
    """Whether single lines were drawn along all four sides."""
    items = path["items"]
    if len(items) not in (3, 4) or any(item[0] != "l" for item in items) or len(items) == 3 and not path.get("closePath"):
        return False
    x0, y0, x1, y1 = path["rect"]
    corners = {(abs(x - x0) < 0.5, abs(y - y0) < 0.5) for item in items for x, y in item[1:3] if min(abs(x - x0), abs(x - x1)) < 0.5 and min(abs(y - y0), abs(y - y1)) < 0.5}
    return len(corners) == 4 and all(abs(item[1][0] - item[2][0]) < 0.5 or abs(item[1][1] - item[2][1]) < 0.5 for item in items)


def read_pictures(page):
    masks = {entry[0]: entry[1] for entry in page.get_images(full=True)}
    frame = page.rect
    scanned = has_scanned_text(page)
    for picture in placed_pictures(page):
        if scanned and _covers(page, picture["bbox"]):
            # The words of this picture are used instead.
            continue
        box = pymupdf.Rect(picture["bbox"])
        whole = frame.contains(box)
        box &= frame
        if box.is_empty or box.width < 1 or box.height < 1:
            continue
        a, b, c, d, _, _ = picture["transform"]
        plain = whole and picture["xref"] and abs(b) < 0.01 and abs(c) < 0.01 and a > 0 and d > 0
        yield Part("picture", *box, picture=picture["xref"] if plain else 0, mask=masks.get(picture["xref"], 0))


# ---------- Sorting out ----------


def holds(outer, inner, room=1.5):
    return outer.x0 - room <= inner.x0 and outer.y0 - room <= inner.y0 and inner.x1 <= outer.x1 + room and inner.y1 <= outer.y1 + room


def _around(outer, part, room=0):
    x, y = (part.x0 + part.x1) / 2, (part.y0 + part.y1) / 2
    return outer.x0 - room <= x <= outer.x1 + room and outer.y0 - room <= y <= outer.y1 + room


def _touch(one, two, room):
    return one.x0 - room <= two.x1 and two.x0 - room <= one.x1 and one.y0 - room <= two.y1 and two.y0 - room <= one.y1


def _groups(parts, near):
    """Groups parts that belong together, also over several steps."""
    groups = []
    for part in parts:
        close = [group for group in groups if any(near(part, other) for other in group)]
        for group in close:
            groups.remove(group)
        groups.append([part] + [other for group in close for other in group])
    return groups


def _hull(kind, parts):
    return Part(kind, min(p.x0 for p in parts), min(p.y0 for p in parts), max(p.x1 for p in parts), max(p.y1 for p in parts))


def _underline(lines, rules):
    """Lines right below words belong to the words."""
    rest = []
    for rule in rules:
        owner = None
        if rule.y1 - rule.y0 < 1:
            for line in lines:
                if -0.02 * line.size < rule.y0 - line.base < 0.35 * line.size and rule.x0 >= line.x0 - 3 and rule.x1 <= line.x1 + 3:
                    owner = line
                    break
        if owner is None:
            rest.append(rule)
            continue
        spans = []
        for span in owner.spans:
            parts = []
            for letter in span.letters:
                below = rule.x0 - 0.5 <= (letter[1] + letter[2]) / 2 <= rule.x1 + 0.5
                if not parts or parts[-1][0] != below:
                    parts.append((below, []))
                parts[-1][1].append(letter)
            for below, letters in parts:
                piece = _like(span, letters)
                piece.underlined = span.underlined or below
                spans.append(piece)
        owner.spans = spans
    return rest


def _highlights(page):
    """The places and colors of a highlighter pen."""
    for note in page.annots(types=[pymupdf.PDF_ANNOT_HIGHLIGHT]):
        points, color = note.vertices or [], note.colors.get("stroke") or (1, 1, 0)
        if len(color) == 3:
            for start in range(0, len(points) - 3, 4):
                yield pymupdf.Quad(points[start : start + 4]).rect, tuple(color)


def _mark_letters(page, lines):
    """Passes links and highlights on to the letters they lie on."""
    marks = [(pymupdf.Rect(link["from"]), "link", link["uri"]) for link in page.get_links() if link.get("uri")]
    marks += [(rect + (0, rect.height / 4, 0, -rect.height / 4), "marker", "".join(f"{round(value * 255):02X}" for value in color)) for rect, color in _highlights(page)]
    for rect, kind, value in marks:
        for line in lines:
            if line.y1 < rect.y0 or line.y0 > rect.y1 or line.x1 < rect.x0 or line.x0 > rect.x1:
                continue
            spans = []
            for span in line.spans:
                parts = []
                for letter in span.letters:
                    inside = rect.x0 - 0.5 <= (letter[1] + letter[2]) / 2 <= rect.x1 + 0.5
                    if not parts or parts[-1][0] != inside:
                        parts.append((inside, []))
                    parts[-1][1].append(letter)
                for inside, letters in parts:
                    piece = _like(span, letters)
                    if inside:
                        setattr(piece, kind, value)
                    spans.append(piece)
            line.spans = spans


def _tick_boxes(boxes, lines, body):
    """Small empty squares are boxes to tick, so they become a letter that can be replaced."""
    found, rest = [], []
    for box in boxes:
        width, height = box.x1 - box.x0, box.y1 - box.y0
        square = 5 <= width <= 16 and abs(width - height) < 0.25 * width
        # Several beside each other are fields for single letters.
        alone = square and not any(other is not box and abs(other.y0 - box.y0) < 2 and 0 < abs(other.x0 - box.x0) < 1.3 * width for other in boxes)
        if alone and box.color is not None and not any(_around(box, line) for line in lines):
            size = height / 0.8
            found.append(Line([Span([("☐", box.x0, box.x1)], "Segoe UI Symbol", size, 0, False, False, 0, box.y1)]))
        else:
            rest.append(box)
    return found, rest


def _formulas(lines, rules):
    """Fractions and other stacked parts of a formula can only be kept as a picture."""
    figures = []
    for group in _groups(lines, lambda a, b: min(a.x1, b.x1) - max(a.x0, b.x0) > 1 and min(a.y1, b.y1) - max(a.y0, b.y0) > 0.2 * min(a.y1 - a.y0, b.y1 - b.y0)):
        if len(group) < 2:
            continue
        main = max(group, key=lambda line: line.length)
        others = [line for line in group if line is not main]
        if main.length > 30:
            small = [line for line in others if line.length <= 8 and line.x1 - line.x0 < 0.3 * (main.x1 - main.x0)]
            for part in _groups(small, lambda a, b: min(a.x1, b.x1) - max(a.x0, b.x0) > -0.1 * main.size):
                if len(part) == 1 and part[0].size < 0.95 * main.size:
                    _weave(main, part[0])
                elif len(part) > 1:
                    _weave_picture(main, part, rules)
                else:
                    continue
                for line in part:
                    lines.remove(line)
            continue
        if sum(line.length for line in group) > 160:
            continue
        figure = _hull("figure", group)
        grown = True
        while grown:
            grown = False
            for line in lines:
                if line not in group and line.length < 40 and min(figure.y1, line.y1) > max(figure.y0, line.y0) and line.x0 < figure.x1 + 1.5 * line.size and line.x1 > figure.x0 - 1.5 * line.size:
                    group.append(line)
                    figure, grown = _hull("figure", group), True
        height = max(line.size for line in group)
        figure.y0, figure.y1, figure.x0, figure.x1 = figure.y0 - 0.25 * height, figure.y1 + 0.25 * height, figure.x0 - 1, figure.x1 + 1
        for line in group:
            lines.remove(line)
        rules[:] = [rule for rule in rules if not _around(figure, rule)]
        figure.inside = group
        figure.formula = True
        figures.append(figure)
    return figures


def _weave_picture(line, parts, rules):
    """Puts a small fraction into a line, as a picture."""
    area = _hull("figure", parts)
    for rule in [rule for rule in rules if _around(area, rule, 1)]:
        rules.remove(rule)
        area = _hull("figure", [area, rule])
    for span in line.spans:
        hidden = [letter for letter in span.letters if area.x0 - 0.5 < (letter[1] + letter[2]) / 2 < area.x1 + 0.5]
        span.letters = [letter for letter in span.letters if letter not in hidden]
        parts = parts + [Line([_like(span, hidden)])] * any(letter[0].strip() for letter in hidden)
    line.spans = [span for span in line.spans if span.letters]
    span = _like(line.spans[0], [("\ufffc", area.x0, area.x1)])
    span.picture = (area.x0 - 0.3, area.y0 - 0.5, area.x1 + 0.3, area.y1 + 1)
    span.inside = sum(part.length for part in parts)
    span.words = "/".join(part.text.strip() for part in sorted(parts, key=lambda part: part.base))
    _insert(line, [span], area.x0)


def _weave(line, small):
    """Puts a small raised or lowered part where it belongs in a line."""
    place = 1 if small.base < line.base - 0.1 * line.size else -1
    letters = [_like(span, span.letters) for span in small.spans]
    for span in letters:
        span.place, span.base = place, small.base
    _insert(line, letters, small.x0)


def _insert(line, letters, x0):
    spans, done = [], False
    for span in line.spans:
        at = next((index for index, letter in enumerate(span.letters) if letter[1] >= x0 - 0.5), None)
        if done or at is None:
            spans.append(span)
            continue
        spans += [_like(span, span.letters[:at])] * (at > 0) + letters + [_like(span, span.letters[at:])]
        done = True
    line.spans = spans if done else spans + letters
    line.measure()


def _is_page(box, page):
    return box.x1 - box.x0 > 0.85 * page.rect.width and box.y1 - box.y0 > 0.85 * page.rect.height


def _sort_artwork(page, lines, tables, rules, boxes, art, pictures):
    """Decides what is a box with text, what is a figure, and what is decoration behind the text."""
    behind, figures, frames, strokes = [], [], [], []
    boxes = [box for box in boxes if any(paint is not None and min(paint) < 0.97 for paint in (box.color, box.fill))]
    for source in (boxes, art, pictures):
        for part in list(source):
            if _is_page(part, page):
                source.remove(part)
                behind.append(part)
    # A box is often drawn twice: once its area, once its border.
    unique = {}
    for box in boxes:
        same = unique.setdefault(tuple(round(value / 2) for value in box.box), box)
        same.fill, same.color, same.width = same.fill or box.fill, same.color or box.color, max(same.width, box.width)
    boxes = list(unique.values())
    others = boxes + art + pictures + tables
    for box in sorted(boxes, key=lambda box: (box.x1 - box.x0) * (box.y1 - box.y0)):
        text = [line for line in lines if _around(box, line)]
        cut = any(other is not box and _touch(box, other, -1) and not holds(box, other) and not holds(other, box) for other in others)
        split = any(not holds(box, line, 4) for line in text)
        busy = sum(1 for part in art if holds(box, part)) > 8 and sum(line.length for line in text) < 200
        if text and not cut and not split and not busy and box.y1 - box.y0 > 8:
            box.kind = "frame"
            frames.append(box)
    loose = [box for box in boxes if box.kind == "box"] + art + pictures
    upright = [rule for rule in rules if rule.x1 - rule.x0 < 1]
    level = [rule for rule in rules if rule.x1 - rule.x0 >= 1]
    for group in _groups(loose, lambda a, b: _touch(a, b, 3)):
        figure = _hull("figure", group)
        text = [line for line in lines if _around(figure, line)]
        letters = sum(line.length for line in text)
        only_pictures = all(part.kind == "picture" for part in group)
        if any(line.length > 60 for line in text) or letters > 300 or only_pictures and letters > 40:
            behind.append(figure)
            figure.inside = group
            continue
        if len(group) > 8 or text:
            # Numbers and names beside a chart belong to it.
            grown = True
            while grown:
                grown = False
                for line in lines:
                    if line not in text and line.length < 30 and _touch(figure, line, 12) and not any(_around(frame, line) and not holds(frame, figure) for frame in frames):
                        text.append(line)
                        figure, grown = _hull("figure", [figure, line]), True
                if len(text) > 80:
                    break
        for line in text:
            lines.remove(line)
        near = [rule for rule in level + upright if _around(figure, rule, 2)]
        for rule in near:
            (upright if rule in upright else level).remove(rule)
            figure = _hull("figure", [figure, rule])
        figure.inside = text
        if len(group) == 1 and not text and not near:
            figure.picture, figure.mask = group[0].picture, group[0].mask
        figures.append(figure)
    # The boxes of a diagram belong to the lines between them.
    for frame in frames:
        near = next((figure for figure in figures if not figure.picture and _touch(figure, frame, 3)), None)
        text = [line for line in lines if _around(frame, line)]
        if near and sum(line.length for line in text) < 60:
            whole = _hull("figure", [near, frame])
            whole.inside = near.inside + text
            figures[figures.index(near)] = whole
            for line in text:
                lines.remove(line)
    # Two halves of one chart, or a chart and its key.
    for group in _groups(figures, lambda a, b: _touch(a, b, -2)):
        if len(group) > 1:
            whole = _hull("figure", group)
            whole.inside = [line for figure in group for line in figure.inside]
            figures = [figure for figure in figures if figure not in group] + [whole]
    frames = [frame for frame in frames if not any(holds(figure, frame) for figure in figures)]
    # Charts that are only made of lines.
    for group in _groups(level + upright, lambda a, b: _touch(a, b, 2)):
        if len(group) == 1 and group[0].x1 - group[0].x0 >= 1:
            continue
        strokes += group
        level = [rule for rule in level if rule not in group]
    free = []
    for rule in level:
        crossed = any(line.y0 < rule.y0 < line.y1 and line.x0 < rule.x1 and rule.x0 < line.x1 for line in lines) or any(_touch(rule, part, -0.5) for part in figures + tables)
        (strokes if crossed or rule.x1 - rule.x0 < 12 else free).append(rule)
    return behind, figures, frames, strokes, free


def _fill_tables(page, every, lines, rules, boxes, art, pictures):
    """Gives every table its text, lines and colors."""
    tables = []
    for found in every:
        x0, y0, x1, y1 = found.box
        tops = list(found.tops)
        part = Part("table", x0, y0, x1, y1, table=found)
        level = [rule for rule in rules if rule.y1 - rule.y0 < 1 and rule.x1 > x0 and rule.x0 < x1 and min(rule.x1, x1) - max(rule.x0, x0) > 0.3 * (rule.x1 - rule.x0)]
        if not found.ruled:
            # A line above or below a row says exactly where the row ends.
            for rule in level:
                if y0 - 8 <= rule.y0 < y0:
                    tops[0] = min(tops[0], rule.y0)
                elif y1 < rule.y0 <= y1 + 8:
                    tops[-1] = max(tops[-1], rule.y0)
                else:
                    for index in range(1, len(tops) - 1):
                        if abs(tops[index] - rule.y0) < 0.3 * min(tops[index] - tops[index - 1], tops[index + 1] - tops[index]):
                            tops[index] = rule.y0
            edges = found.edges
            edges[0], edges[-1] = min(edges[0], x0) - 2, max(edges[-1], x1) + 2
            part.x0, part.x1 = edges[0], edges[-1]
        part.y0, part.y1 = tops[0], tops[-1]
        found.tops = tops
        tables.append(part)
    kept = []
    for part in tables:
        edges, tops = part.table.edges, part.table.tops
        for cell in part.table.cells:
            cell.x0, cell.x1, cell.y0, cell.y1 = edges[cell.column], edges[cell.column + cell.columns], tops[cell.row], tops[cell.row + cell.rows]
        drawn = sum(1 for item in art + [box for box in boxes if box.color is not None] if _touch(part, item, 0))
        curved = sum(1 for item in art if _touch(part, item, -1) and not any(holds(cell, item, 2) for cell in part.table.cells))
        if part.table.ruled and curved:
            continue
        if not part.table.ruled and (drawn > 2 or _uneven(part, lines)):
            continue
        kept.append(part)
        own = {}
        for cell in part.table.cells:
            for row in range(cell.row, cell.row + cell.rows):
                for column in range(cell.column, cell.column + cell.columns):
                    own[row, column] = cell
            cell.atoms, cell.fill = [], None
        part.own = own

        def place(values, value):
            return max(0, min(len(values) - 2, sum(1 for edge in values if edge <= value) - 1))

        for line in [line for line in lines if part.y0 <= line.base - 0.25 * line.size <= part.y1 and line.x1 > part.x0 and line.x0 < part.x1]:
            row = place(tops, line.base - 0.25 * line.size)
            cuts = []
            for column, edge in enumerate(edges):
                if line.x0 + 1 < edge < line.x1 - 1:
                    left, right = own.get((row, column - 1)), own.get((row, column))
                    if left is None or left is not right:
                        cuts.append(edge)
            pieces = _cut(line.spans, _between_letters(line, cuts))
            keep = []
            for spans in pieces:
                piece = Line(spans)
                middle = (piece.x0 + piece.x1) / 2
                cell = own.get((row, place(edges, middle)))
                if cell is None or not part.x0 - 3 <= middle <= part.x1 + 3:
                    keep.append(piece)
                else:
                    cell.atoms.append(piece)
            at = lines.index(line)
            lines[at : at + 1] = keep
        inner = Part("", part.x0 - 3, part.y0 - 3, part.x1 + 3, part.y1 + 3)
        part.rules = [rule for rule in rules if holds(inner, rule)]
        taken = {id(rule) for rule in part.rules}
        rules[:] = [rule for rule in rules if id(rule) not in taken]
        for box in [box for box in boxes if _touch(inner, box, 0) and (holds(inner, box) or box.fill and not _is_page(box, page))]:
            if any(holds(cell, box, 1) and (box.x1 - box.x0 < 0.8 * (cell.x1 - cell.x0) or box.y1 - box.y0 < 0.6 * (cell.y1 - cell.y0)) for cell in part.table.cells):
                continue
            if box.color is not None:
                part.rules += [
                    Part("rule", box.x0, y, box.x1, y, color=box.color, width=box.width) for y in (box.y0, box.y1)
                ] + [Part("rule", x, box.y0, x, box.y1, color=box.color, width=box.width) for x in (box.x0, box.x1)]
            used = box.fill is None
            for cell in part.table.cells:
                if box.fill is not None and min(box.x1, cell.x1) - max(box.x0, cell.x0) > 0.7 * (cell.x1 - cell.x0) and min(box.y1, cell.y1) - max(box.y0, cell.y0) > 0.6 * (cell.y1 - cell.y0):
                    cell.fill, used = box.fill, True
            if holds(inner, box) and (used or min(box.fill) > 0.97):
                boxes.remove(box)
        for source in (boxes, art, pictures):
            for item in list(source):
                if holds(part, item):
                    cell = own.get((place(tops, (item.y0 + item.y1) / 2), place(edges, (item.x0 + item.x1) / 2)))
                    if cell is not None and holds(cell, item, 3):
                        source.remove(item)
                        cell.atoms.append(item)
    return kept


def _uneven(part, lines):
    """Whether the texts of a table without lines stand at different heights. Then they are separate blocks of text."""
    tops, uneven, crowded, rows = part.table.tops, 0, 0, 0
    for top, bottom in zip(tops, tops[1:]):
        row = [line for line in lines if top <= line.base - 0.25 * line.size < bottom and line.x1 > part.x0 and line.x0 < part.x1]
        if len(row) > 1:
            rows += 1
            uneven += max(line.base for line in row) - min(line.base for line in row) > 0.35 * min(line.size for line in row)
            held = [sum(1 for edge in part.table.edges[1:-1] if edge <= (line.x0 + line.x1) / 2) for line in row]
            crowded += len(set(held)) < len(held)
    return uneven > 0.3 * rows or crowded > 0.3 * rows


def _between_letters(line, cuts):
    """Moves each cut to the nearest space, so that no word is cut in two."""
    if not cuts:
        return []
    seen = [letter for span in line.spans for letter in span.letters if letter[0].strip()]
    gaps = [((a[2] + b[1]) / 2, b[1] - a[2]) for a, b in zip(seen, seen[1:]) if b[1] - a[2] > 0.12 * line.size]
    places = []
    for cut in cuts:
        near = [gap for gap in gaps if abs(gap[0] - cut) < 1.5 * line.size]
        if near:
            places.append(min(near, key=lambda gap: abs(gap[0] - cut) - gap[1])[0])
    return sorted(set(places))


def _finish_cell(cell):
    """Turns loose artwork in a cell into figures."""
    lines = [atom for atom in cell.atoms if atom.kind == "line"]
    loose = [atom for atom in cell.atoms if atom.kind != "line"]
    ticks, loose_boxes = _tick_boxes([atom for atom in loose if atom.kind == "box"], lines, 10)
    lines = _join_neighbours(lines + ticks)
    figures, letters = [], 0
    for group in _groups(loose_boxes + [atom for atom in loose if atom.kind != "box"], lambda a, b: _touch(a, b, 3)):
        figure = _hull("figure", group)
        text = [line for line in lines if _around(figure, line)]
        if sum(line.length for line in text) > 40:
            continue
        figure.inside = text
        if len(group) == 1 and not text:
            figure.picture, figure.mask = group[0].picture, group[0].mask
        lines = [line for line in lines if line not in text]
        letters += sum(line.length for line in text)
        figures.append(figure)
    for line in lines:
        _mark_bullet(line)
    cell.flow = arrange(lines + figures, cell.x0, cell.x1)
    return letters


# ---------- Reading order ----------


@dataclass(eq=False)
class Row:
    """Things that stand beside each other: texts with tabs between them, columns, or a grid without lines."""

    kind: str
    parts: list
    y0: float
    y1: float


@dataclass(eq=False)
class Paragraph:
    lines: list
    right: float  # Where the text around it ends.
    kind: str = "paragraph"

    @property
    def y0(self):
        return self.lines[0].y0

    @property
    def y1(self):
        return self.lines[-1].y1


def _bands(atoms):
    bands = []
    for atom in sorted(atoms, key=lambda atom: (atom.y0, atom.x0)):
        if bands and atom.y0 < bands[-1]["y1"] - 0.12 * min(atom.y1 - atom.y0, bands[-1]["y1"] - bands[-1]["y0"], 12):
            bands[-1]["atoms"].append(atom)
            bands[-1]["y1"] = max(bands[-1]["y1"], atom.y1)
        else:
            bands.append({"atoms": [atom], "y0": atom.y0, "y1": atom.y1})
    return bands


def _free(atoms):
    """The empty strips between these parts, from left to right."""
    strips, end = [], None
    for atom in sorted(atoms, key=lambda atom: atom.x0):
        if end is not None and atom.x0 - end > 2:
            strips.append((end, atom.x0))
        end = atom.x1 if end is None else max(end, atom.x1)
    return strips


def _narrow(strips, atoms):
    """What stays empty of the strips when these parts are added."""
    left = []
    for x0, x1 in strips:
        pieces = [(x0, x1)]
        for atom in atoms:
            pieces = [piece for a, b in pieces for piece in ((a, min(b, atom.x0)), (max(a, atom.x1), b)) if piece[1] - piece[0] > 4]
        left += pieces
    return left


def arrange(atoms, x0, x1, top=False):
    """Puts everything in the order in which it is read."""
    bands = _bands(atoms)
    flow, plain, index = [], [], 0

    def flush():
        flow.extend(_paragraphs(plain, x0, x1))
        plain.clear()

    while index < len(bands):
        band = bands[index]
        strips = _free(band["atoms"])
        if not strips:
            plain.extend(sorted(band["atoms"], key=lambda atom: atom.y0))
            index += 1
            continue
        end, last = index + 1, index
        while end < len(bands):
            if top and (index == 0 or end == len(bands) - 1) and _is_margin(bands[0 if index == 0 else end], bands[end]["y0"] - bands[end - 1]["y1"]):
                break
            narrowed = _narrow(strips, bands[end]["atoms"])
            sided = len(_free(bands[end]["atoms"])) == 0
            distance = bands[end]["y0"] - bands[end - 1]["y1"]
            if not narrowed or sided and distance > 40:
                break
            strips, end = narrowed, end + 1
            if not sided:
                last = end - 1
        # What only stands on one side at the end belongs to the columns when it goes on without a gap.
        stop = last + 1
        while stop < end and bands[stop]["y0"] - bands[stop - 1]["y1"] < 14:
            stop += 1
        chosen = bands[index:stop]
        strips = [strip for strip in strips if all(any(side(atom, strip) for band in chosen for atom in band["atoms"]) for side in (lambda a, s: a.x1 <= s[0] + 1, lambda a, s: a.x0 >= s[1] - 1))]
        every = [atom for band in chosen for atom in band["atoms"]]
        parts = _divide(every, strips)
        prose = sum(1 for part in parts if _is_prose(part, x1 - x0))
        columns = len(parts) > 1 and (prose > 1 or top and prose and bands[stop - 1]["y1"] - band["y0"] > 200)
        if columns:
            # A column can start higher than the one beside it.
            while plain and index > 0:
                above = bands[index - 1]
                if any(atom not in plain for atom in above["atoms"]) or not _narrow(strips, above["atoms"]) or band["y0"] - above["y1"] > 30:
                    break
                if len(_narrow(strips, above["atoms"])) < len(strips):
                    break
                plain[:] = [atom for atom in plain if atom not in above["atoms"]]
                chosen, index = [above] + chosen, index - 1
                band = above
            every = [atom for part in chosen for atom in part["atoms"]]
            parts = _divide(every, strips)
        flush()
        if not columns and all(_on_one_line(part["atoms"]) for part in chosen):
            for part in chosen:
                if len(part["atoms"]) > 1:
                    flush()
                    flow.append(Row("tabs", sorted(part["atoms"], key=lambda atom: atom.x0), part["y0"], part["y1"]))
                else:
                    plain.extend(part["atoms"])
        elif len(parts) < 2:
            plain.extend(sorted(every, key=lambda atom: (atom.y0, atom.x0)))
        else:
            sides = [min(atom.x0 for atom in part) for part in parts], [max(atom.x1 for atom in part) for part in parts]
            cells = [(left, right, arrange(part, left, right)) for part, left, right in zip(parts, *sides)]
            flow.append(Row("columns" if columns and top else "grid", cells, min(atom.y0 for atom in every), max(atom.y1 for atom in every)))
        index = stop
    flush()
    return flow


def _is_margin(band, distance):
    """Whether this is only a page number or a title at the top or bottom of a page."""
    return distance > 7 and _on_one_line(band["atoms"]) and sum(atom.length for atom in band["atoms"]) < 70


def _divide(atoms, strips):
    parts = [[] for _ in range(len(strips) + 1)]
    for atom in atoms:
        parts[sum(1 for strip in strips if (atom.x0 + atom.x1) / 2 > (strip[0] + strip[1]) / 2)].append(atom)
    return [part for part in parts if part]


def _is_prose(atoms, width):
    lines = [atom for atom in atoms if atom.kind == "line"]
    if len(lines) < 4:
        return False
    span = max(line.x1 for line in lines) - min(line.x0 for line in lines)
    return span > 0.2 * width and median(line.x1 - line.x0 for line in lines) > 0.6 * span and median(line.length for line in lines) > 16


def _on_one_line(atoms):
    return all(atom.kind == "line" for atom in atoms) and max(atom.base for atom in atoms) - min(atom.base for atom in atoms) < 0.35 * max(atom.size for atom in atoms)


def _paragraphs(atoms, x0, x1):
    """Joins lines to paragraphs."""
    result, block = [], []

    def close():
        if block:
            result.extend(_split_block(block, x0, x1))
            block.clear()

    for atom in atoms:
        if atom.kind != "line":
            close()
            result.append(atom)
            continue
        if block:
            before = block[-1]
            step = atom.base - before.base
            size = max(before.size, atom.size)
            steady = len(block) < 2 or abs(step - (before.base - block[-2].base)) < 0.2 * size
            if abs(before.size - atom.size) > 0.12 * size or not 0.7 * size < step < 2.1 * size or not steady or _look(before) != _look(atom):
                close()
        block.append(atom)
    close()
    return result


def _look(line):
    """Headings are often only bold, and never part of the text below them."""
    return all(span.bold for span in line.spans if span.text.strip())


def _first_word(line):
    letters = [letter for span in line.spans for letter in span.letters]
    word = []
    for letter in letters:
        if letter[0] in " \t":
            break
        word.append(letter)
    return word[-1][2] - word[0][1] if word else 0


def _split_block(block, x0, x1):
    right = max(line.x1 for line in block)
    room = 0.27 * block[0].size
    fits = [before.x1 + room + _first_word(line) <= right + 0.5 for before, line in zip(block, block[1:])]
    # Lines that end long before the right side were probably meant to end there.
    narrow = right < x1 - 0.2 * (x1 - x0) and (len(block) < 3 or sum(fits) > 0.34 * len(fits))
    paragraphs = [[block[0]]]
    for index, line in enumerate(block[1:]):
        group = paragraphs[-1]
        start = group[0].hang if group[0].hang is not None else group[1].x0 if len(group) > 1 else None
        if start is not None:
            lined_up = abs(line.x0 - start) < 2.5
        else:
            lined_up = -2 < group[0].x0 - line.x0 < 45 or BULLET.match(group[0].text) and 3 < line.x0 - group[0].x0 < 2.5 * line.size
        middle = right - min(line.x0 for line in block) > 0.7 * (x1 - x0) and abs((group[-1].x0 + group[-1].x1) - (line.x0 + line.x1)) < 4 and abs(group[-1].x0 - line.x0) > 2.5 and line.x0 > x0 + 4
        if LEADER.search(group[-1].text) or line.hang is not None and BULLET.match(line.text.replace("\t", " ")) or fits[index] or narrow or not (lined_up or middle):
            paragraphs.append([line])
        else:
            group.append(line)
    return [Paragraph(group, right if len(block) > 2 else x1) for group in paragraphs]


# ---------- The whole page ----------


def read_page(page):
    rotated = page.rotation
    tables = []
    # Finding tables turns a sideways page upright, so everything else is read after that.
    if rotated:
        turn_page(page)
    found = find_tables(page)
    lines, turned = read_lines(page)
    letters = sum(line.length for line in lines)
    rules, boxes, art = read_drawings(page)
    pictures = list(read_pictures(page))
    if found:
        tables = _fill_tables(page, found, lines, rules, boxes, art, pictures)
    every = lines + [line for part in tables for cell in part.table.cells for line in cell.atoms if line.kind == "line"]
    _mark_letters(page, every)
    body = median([line.size for line in lines]) if lines else 10
    ticks, boxes = _tick_boxes(boxes, lines, body)
    lines = _join_neighbours(lines + ticks)
    rules = _underline(lines, rules)
    pictured = 0
    formulas = _formulas(lines, rules)
    behind, figures, frames, strokes, rules = _sort_artwork(page, lines, tables, rules, boxes, art, pictures)
    figures += formulas
    for line in lines:
        _mark_bullet(line)
    pictured += sum(getattr(span, "inside", 0) for line in lines for span in line.spans)
    for figure in figures:
        pictured += sum(line.length for line in figure.inside)
    for part in tables:
        own = _underline([line for cell in part.table.cells for line in cell.atoms if line.kind == "line"], part.rules)
        part.rules = own
        for cell in part.table.cells:
            pictured += _finish_cell(cell)
    atoms = lines + figures + tables + rules
    # The smallest box around something holds it, and boxes can lie inside other boxes.
    frames.sort(key=lambda frame: (frame.x1 - frame.x0) * (frame.y1 - frame.y0))
    for index, frame in enumerate(frames):
        inside = [atom for atom in atoms if holds(frame, atom, 4)]
        atoms = [atom for atom in atoms if atom not in inside] + [frame]
        frame.flow = arrange(inside, frame.x0, frame.x1)
    # Sideways names that are part of a chart are in its picture already.
    turned = [entry for entry in turned if not any(_around(figure, Part("", *entry[2])) for figure in figures)]
    left = min((atom.x0 for atom in atoms), default=0)
    right = max((atom.x1 for atom in atoms), default=page.rect.width)
    tangled = sum(1 for index, a in enumerate(atoms) for b in atoms[index + 1 :] if _touch(a, b, -2) and not a.kind == b.kind == "line")
    # Brackets made of several pieces only fit when everything keeps its place.
    stacked = any(STACKED & set(line.text) for line in every)
    flow = arrange(atoms, left, right, top=True)
    return Page(page.rect.width, page.rect.height, flow, left, right, turned, behind, strokes, pictured, letters, tangled > 2 or stacked or len(strokes) > 12, has_scanned_text(page))


# ---------- Headings ----------


def look_of(lines):
    """The size of the letters, and whether all of them are bold."""
    size = max(line.size for line in lines)
    return round(size * 2) / 2, all(span.bold for line in lines for span in line.spans if span.text.strip())


def find_headings(looks, blocks, levels):
    """Gives a level to every block that looks like a heading. Looks counts the letters of each size."""
    if not looks:
        return
    body = looks.most_common(1)[0][0][0]

    def heads(block):
        if block.look is None or not 2 < len(block.text) <= 120 or block.text[0].islower() or not any(letter.isalpha() for letter in block.text) or block.text[-1:] in ",;" or block.text[0] in MARKS:
            return False
        size, bold = block.look
        numbered = re.match(r"\d+(\.\d+)+\.?\s", block.text) is not None
        return size >= 1.12 * body or bold and (size >= body or numbered and size >= 0.85 * body) and block.text[-1:] != "."

    found = [block for block in blocks if heads(block)]
    # A document in which half of the text looks like a heading has none.
    if not found or len(found) > 0.5 * sum(1 for block in blocks if block.look) + 1:
        return
    order = {look: min(index, levels - 1) for index, look in enumerate(sorted({block.look for block in found}, reverse=True))}
    for block in found:
        block.level = order[block.look]


def hyphen(line, following, words):
    """What to do with a hyphen at the end of a line: "drop", "keep", or None when there is none."""
    if line.text.endswith("\u00ad"):
        return "drop"
    rest = re.match(r"[^\W\d_]+", following.text)
    if not line.text.endswith("-") or not rest:
        return None
    word = re.search(r"([^\W\d_]{2,})-$", line.text)
    if not word or not rest.group()[0].islower():
        return "keep"
    first, second = word.group(1).lower(), rest.group().lower()
    if f"{first}-{second}" in words:
        return "keep"
    # "high-" and "level" are words of their own, "multi-" and "plicative" are not.
    return "keep" if f"{first}{second}" not in words and len(second) > 3 and first in words and second in words else "drop"


def vocabulary(document):
    """The words of a document, to tell a word with a hyphen from one that was cut at the end of a line."""
    words = set()
    for number in range(min(len(document), 300)):
        text = document[number].get_text().lower()
        words.update(re.findall(r"(?<![\w-])[^\W\d_]+(?:-[^\W\d_]+)?(?![\w-])", text))
    return words
