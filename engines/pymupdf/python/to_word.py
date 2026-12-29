"""PDF to Word: text that flows, real tables, and pictures. Each page of the PDF stays one page."""

import io
import math
import os
import re
from collections import Counter
from functools import lru_cache
from statistics import median

import pymupdf

import pil_stand_in
from fonts import family, stand_in
from layout import Page, Paragraph, find_headings, hyphen, look_of, read_lines, read_page, vocabulary
from packing import count_in, finish, save
from pictures import draw, picture_bytes, without_text

pil_stand_in.install()

from docx import Document  # noqa: E402
from docx.opc.constants import RELATIONSHIP_TYPE  # noqa: E402
from docx.shared import Emu  # noqa: E402
from lxml import etree  # noqa: E402

POINT = 12700
KNOWN = {"Times New Roman", "Arial", "Courier New", "Calibri", "Cambria", "Cambria Math", "Segoe UI Symbol"}
LEVELS = 4
SLACK = 18  # Room at the bottom of each page, in case another font needs one line more.
NAMES = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "wps": "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
}
SPACES = " ".join(f'xmlns:{short}="{name}"' for short, name in NAMES.items())
# The letters of these fonts are as wide as those of the fonts Word uses instead.
MEASURES = {"Times New Roman": ("tiro", "tibo", "tiit", "tibi"), "Arial": ("helv", "hebo", "heit", "hebi"), "Courier New": ("cour", "cobo", "coit", "cobi")}


def twips(value):
    return round(value * 20)


def emu(value):
    return round(value * POINT)


def escape(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def shade(color):
    if len(color) == 4:
        cyan, magenta, yellow, black = color
        color = [(1 - part) * (1 - black) for part in (cyan, magenta, yellow)]
    elif len(color) == 1:
        color = color * 3
    return "".join(f"{round(max(0, min(1, value)) * 255):02X}" for value in color)


@lru_cache(None)
def _measure(name, bold, italic):
    return pymupdf.Font(MEASURES[name][bold + 2 * italic]) if name in MEASURES else None


@lru_cache(None)
def _width(name, bold, italic, letter):
    font = _measure(name, bold, italic)
    if font is None:
        return None
    code = ord(letter)
    return font.glyph_advance(code) if font.has_glyph(code) else None


class Block:
    """A paragraph or table that is ready to be written. Only its distance to the next one can still change."""

    def __init__(self, kind, xml, before=0, look=None, text=""):
        self.kind, self.xml, self.before, self.after = kind, xml, before, 0
        self.look, self.text = look, text
        self.section, self.level = "", None

    def write(self):
        if self.kind == "table":
            return self.xml
        level = "" if self.level is None else f'<w:outlineLvl w:val="{self.level}"/>'
        return self.xml.replace("@before", str(twips(self.before))).replace("@after", str(twips(self.after))).replace("@end", level + self.section)


class Writer:
    def __init__(self, document):
        self.document = document
        self.book = Document()
        self.part = self.book.part
        self.links = {}
        self.count = 0
        self.families = {}
        self.words = vocabulary(document)
        self.written = 0

    # ---------- Text ----------

    def _spacing(self, span, name, size):
        """How much wider or narrower the letters must stand so that lines stay as long as they were."""
        actual = expected = pairs = 0
        for one, two in zip(span.letters, span.letters[1:]):
            if one[0] in " \t" or two[0] in " \t" or not 0 < two[1] - one[1] < 2 * span.size:
                continue
            width = _width(name, span.bold, span.italic, one[0]) if name in MEASURES else (one[2] - one[1]) / span.size
            if width is None:
                continue
            actual, expected, pairs = actual + two[1] - one[1], expected + width * size, pairs + 1
        if pairs < 3:
            return 0
        value = (actual - expected) / pairs
        return 0 if abs(value) < 0.05 else max(-0.06 * size, min(value, size))

    def _run(self, span, text, main, less=0):
        if span.picture:
            self.tall = True
            box = span.picture
            data = self._graphic(draw(self.page, box), box[2] - box[0], box[3] - box[1])
            # Lowered, so that the middle of the fraction stands at the height of the text.
            down = round((box[3] - span.base) * 2)
            return f'<w:r><w:rPr><w:position w:val="{-down}"/></w:rPr><w:drawing>{etree.tostring(data).decode()}</w:drawing></w:r>'
        name = family(span.font, span.flags)
        italic = span.italic and name != "Cambria Math"
        self.families.setdefault(name, stand_in(span.font, span.flags))
        # Word makes raised letters smaller by itself.
        size = max(1, round((main if span.place else span.size) * 2) / 2)
        spacing = 0 if span.place else self._spacing(span, name, size)
        spacing = round((spacing - less) * 20) / 20 if spacing or less else 0
        settings = [f'<w:rFonts w:ascii="{escape(name)}" w:hAnsi="{escape(name)}" w:eastAsia="{escape(name)}" w:cs="{escape(name)}"/>']
        settings += ["<w:b/>"] * span.bold + ["<w:i/>"] * italic
        if span.color:
            settings.append(f'<w:color w:val="{span.color:06X}"/>')
        if spacing:
            settings.append(f'<w:spacing w:val="{twips(spacing)}"/>')
        settings.append(f'<w:sz w:val="{round(size * 2)}"/>')
        if span.underlined:
            settings.append('<w:u w:val="single"/>')
        if span.marker:
            settings.append(f'<w:shd w:val="clear" w:color="auto" w:fill="{span.marker}"/>')
        if span.place:
            settings.append(f'<w:vertAlign w:val="{"superscript" if span.place > 0 else "subscript"}"/>')
        body = "".join(
            "<w:tab/>" if piece == "\t" else "<w:softHyphen/>" if piece == "\u00ad" else f'<w:t xml:space="preserve">{escape(piece)}</w:t>'
            for piece in re.split("([\t\u00ad])", text)
            if piece
        )
        self.written += len(re.sub(r"[\s\u00ad]", "", text))
        run = f"<w:r><w:rPr>{''.join(settings)}</w:rPr>{body}</w:r>"
        if span.link:
            if span.link not in self.links:
                self.links[span.link] = self.part.relate_to(span.link, RELATIONSHIP_TYPE.HYPERLINK, is_external=True)
            run = f'<w:hyperlink r:id="{self.links[span.link]}">{run}</w:hyperlink>'
        return run

    def _too_wide(self, line, end):
        """How much closer the letters of a line must stand, or Word would move its last word down."""
        start, needed, letters = line.x0 if line.hang is None else line.hang, 0, 0
        for span in line.spans:
            name = family(span.font, span.flags)
            size = round(span.size * 2) / 2
            spacing = 0 if span.place or span.picture else self._spacing(span, name, size)
            for letter, x0, x1 in span.letters:
                if letter == "\t":
                    needed = letters = 0
                    continue
                width = None if span.place or span.picture else _width(name, span.bold, span.italic, letter)
                needed += (x1 - x0 if width is None else width * size) + spacing
                letters += 1
        over = needed + 0.5 - (end - start)
        return min(over / letters + 0.03, 0.07 * line.size) if over > 0 and letters else 0

    def _text(self, lines, end=None):
        """The runs of a paragraph. The lines become one text again."""
        pieces = []
        for number, line in enumerate(lines):
            less = 0 if end is None else self._too_wide(line, end)
            for span in line.spans:
                pieces.append([span, span.text, line.size, less])
            if number == len(lines) - 1:
                break
            last, following = pieces[-1], lines[number + 1]
            broken = hyphen(line, following, self.words)
            if broken == "drop":
                if last[1].endswith("-"):
                    # This hyphen only shows where a line ends.
                    last[1] = last[1][:-1] + "\u00ad"
                    self.written += 1
            elif broken is None and not last[1].endswith(" "):
                last[1] += " "
        return "".join(self._run(*piece) for piece in pieces)

    def _properties(self, line, left, first, right, align="left", tabs=(), extra=""):
        stops = "".join(f'<w:tab w:val="{kind}" w:pos="{twips(place)}"/>' for kind, place in tabs)
        indent = f' w:firstLine="{twips(first)}"' if first > 0 else f' w:hanging="{twips(-first)}"' if first < 0 else ""
        return (
            f"<w:pPr>{extra}{f'<w:tabs>{stops}</w:tabs>' if stops else ''}<w:spacing w:before=\"@before\" w:after=\"@after\" {line}/>"
            f'<w:ind w:left="{twips(left)}" w:right="{twips(right)}"{indent}/><w:jc w:val="{align}"/>@end</w:pPr>'
        )

    @staticmethod
    def _exact(height):
        return f'w:line="{max(20, twips(height))}" w:lineRule="exact"'

    def gap(self, height, content="", before=0):
        """An almost empty paragraph. Word needs one between tables and at some other places."""
        height = max(1, height)
        return Block("paragraph", f'<w:p>{self._properties(self._exact(height), 0, 0, 0)}<w:r><w:rPr><w:sz w:val="2"/></w:rPr></w:r>{content}</w:p>', before)

    def paragraph(self, lines, left, right, limit, y, sure_right=False):
        first, last = lines[0], lines[-1]
        size = max(line.size for line in lines)
        tallest = max(line.tallest for line in lines)
        pitch = max((last.base - first.base) / (len(lines) - 1) if len(lines) > 1 else 1.2 * size, 1.02 * tallest)
        start = first.base - 0.8 * pitch
        if start < y and len(lines) == 1:
            pitch = max(1.02 * tallest, first.base + 0.22 * size - y)
            start = first.base - 0.8 * pitch
        before = max(0, start - y)
        width = right - left
        margin_left, margin_right = min(line.x0 for line in lines) - left, right - max(line.x1 for line in lines)
        align, tabs, indent, first_line = "left", [], margin_left, 0
        middle = abs(margin_left - margin_right) < max(3, 0.02 * width)
        spare = 0.05 * (first.x1 - first.x0) + 0.3 * size
        if len(lines) == 1:
            if first.hang is not None:
                indent, first_line = first.hang - left, first.x0 - first.hang
                tabs = [("left", indent)]
            if sure_right or margin_right < 2 and margin_left > 0.3 * width:
                align, indent, first_line, tabs = "right", min(0, margin_left - spare), 0, []
                place = margin_right
            elif middle and margin_left > 6:
                align, indent, place = "center", margin_left - spare, margin_right - spare
                first_line, tabs = 0, []
            else:
                place = min(0, margin_right) - spare
        else:
            inner = lines[1:-1] or lines[1:]
            starts, ends = [line.x0 for line in lines[1:]], [line.x1 for line in lines[:-1]]
            indent = median(starts) - left
            first_line = first.x0 - left - indent
            if first.hang is not None:
                tabs = [("left", indent)]
            if abs(first_line) < 0.6:
                first_line = 0
            centers = [line.x0 + line.x1 for line in lines]
            if max(starts + [first.x0]) - min(starts + [first.x0]) > 3 and max(centers) - min(centers) < 5 and first.hang is None:
                align, indent, first_line = "center", margin_left - 0.5 * size, 0
                place = margin_right - 0.5 * size
            elif max(ends) - min(ends) < 1.2 and (len(ends) > 1 or abs(limit - ends[0]) < 1.2) and inner:
                align, place = "both", right - max(ends)
            else:
                place = min(margin_right, right - limit) - 0.35 * size
        self.tall = False
        text = self._text(lines, right - place)
        exact = self._exact(pitch).replace("exact", "atLeast") if self.tall else self._exact(pitch)
        look = look_of(lines)
        xml = f"<w:p>{self._properties(exact, indent, first_line, place, align, tabs)}{text}</w:p>"
        self.looks[look] += sum(line.length for line in lines)
        return Block("paragraph", xml, before, look, " ".join(line.text for line in lines).strip()), y + before + pitch * len(lines)

    def tabs(self, lines, left, right, y):
        """Texts beside each other in one line, with tabs between them."""
        size = max(line.size for line in lines)
        base = median(line.base for line in lines)
        tallest = max(line.tallest for line in lines)
        pitch = max(1.2 * size, 1.02 * tallest)
        if base - 0.8 * pitch < y:
            pitch = max(1.02 * tallest, base + 0.22 * size - y)
        before = max(0, base - 0.8 * pitch - y)
        stops, body = [], self._text(lines[:1])
        for line in lines[1:]:
            at_end = line is lines[-1] and right - line.x1 < 2
            stops.append(("right", line.x1 - left) if at_end else ("left", line.x0 - left))
            body += "<w:r><w:tab/></w:r>" + self._text([line])
        first = lines[0]
        if first.hang is not None:
            stops.insert(0, ("left", first.hang - left))
        for line in lines:
            self.looks[round(line.size * 2) / 2, False] += line.length
        xml = f"<w:p>{self._properties(self._exact(pitch), first.x0 - left, 0, min(0, right - lines[-1].x1) - 0.5 * size, 'left', stops)}{body}</w:p>"
        return Block("paragraph", xml, before), y + before + pitch

    # ---------- Pictures ----------

    def _graphic(self, data, width, height):
        self.count += 1
        inline = self.part.new_pic_inline(io.BytesIO(data), Emu(emu(width)), Emu(emu(height)))
        inline.docPr.set("id", str(self.count))
        return inline

    def _data(self, page, figure):
        if figure.picture:
            data = picture_bytes(self.document, figure.picture, figure.mask)
            if data:
                return data
        return draw(page, figure.box)

    def figure(self, part, left, right, y):
        width, height = part.x1 - part.x0, part.y1 - part.y0
        try:
            inline = etree.tostring(self._graphic(self._data(self.page, part), width, height)).decode()
        except MemoryError:
            raise
        except Exception:
            inline = etree.tostring(self._graphic(draw(self.page, part.box), width, height)).decode()
        before = max(0, part.y0 - y)
        middle = abs((part.x0 - left) - (right - part.x1)) < 6 and part.x0 - left > 10
        xml = (
            f"<w:p>{self._properties('w:line=\"240\" w:lineRule=\"auto\"', 0 if middle else part.x0 - left, 0, min(0, right - part.x1), 'center' if middle else 'left')}"
            f'<w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:drawing>{inline}</w:drawing></w:r></w:p>'
        )
        return Block("paragraph", xml, before), y + before + height + 0.5

    def _anchor(self, x, y, width, height, inside, behind):
        self.count += 1
        return (
            f'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{self.count}" behindDoc="{int(behind)}" locked="0" layoutInCell="1" allowOverlap="1">'
            f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>{emu(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>{emu(y)}</wp:posOffset></wp:positionV>'
            f'<wp:extent cx="{max(1, emu(width))}" cy="{max(1, emu(height))}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="{self.count}" name="Item {self.count}"/><wp:cNvGraphicFramePr/>{inside}</wp:anchor>'
        )

    def placed_picture(self, data, box):
        inline = self._graphic(data, box[2] - box[0], box[3] - box[1])
        graphic = etree.tostring(inline.find(f"{{{NAMES['a']}}}graphic")).decode()
        return f"<w:r><w:drawing>{self._anchor(box[0], box[1], box[2] - box[0], box[3] - box[1], graphic, True)}</w:drawing></w:r>"

    def _shape(self, x, y, width, height, form, paint, text="", turn=0, behind=False, body=""):
        rotation = f' rot="{turn}"' if turn else ""
        graphic = (
            f'<a:graphic><a:graphicData uri="{NAMES["wps"]}"><wps:wsp><wps:cNvSpPr{" txBox=\"1\"" if text else ""}/><wps:spPr><a:xfrm{rotation}><a:off x="0" y="0"/><a:ext cx="{max(1, emu(width))}" cy="{max(1, emu(height))}"/></a:xfrm>'
            f'<a:prstGeom prst="{form}"><a:avLst/></a:prstGeom>{paint}</wps:spPr>{f"<wps:txbx><w:txbxContent>{text}</w:txbxContent></wps:txbx>" if text else ""}'
            f'<wps:bodyPr rot="0" vert="horz" wrap="{body or "none"}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic>'
        )
        return f'<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>{self._anchor(x, y, width, height, graphic, behind)}</w:drawing></mc:Choice></mc:AlternateContent></w:r>'

    def stroke(self, rule):
        paint = f'<a:noFill/><a:ln w="{emu(max(0.25, rule.width))}"><a:solidFill><a:srgbClr val="{shade(rule.color)}"/></a:solidFill></a:ln>'
        return self._shape(rule.x0, rule.y0, rule.x1 - rule.x0, rule.y1 - rule.y0, "line", paint, behind=True)

    def placed_text(self, lines, direction, box):
        """A text box at a fixed place, for text that is turned or that cannot flow."""
        size = max(line.size for line in lines)
        pitch = (lines[-1].base - lines[0].base) / (len(lines) - 1) if len(lines) > 1 else max(1.2 * size, 1.05 * lines[0].tallest)
        paragraphs = "".join(f"<w:p>{self._properties(self._exact(pitch), line.x0 - min(l.x0 for l in lines) if direction[0] > 0.99 else 0, 0, -40)}{self._text([line])}</w:p>" for line in lines)
        paragraphs = paragraphs.replace("@before", "0").replace("@after", "0").replace("@end", "")
        if direction[0] > 0.99:
            x, y = min(line.x0 for line in lines), lines[0].base - 0.8 * pitch
            return self._shape(x, y, max(line.x1 for line in lines) - x + size, pitch * len(lines) + 2, "rect", "<a:noFill/>", paragraphs)
        angle = math.atan2(direction[1], direction[0])
        sine, cosine = abs(math.sin(angle)), abs(math.cos(angle))
        across, down, height = box[2] - box[0], box[3] - box[1], pitch
        letters = sum(line.length for line in lines)
        width = down if sine > 0.99 else across if cosine > 0.99 else max(size, (across - height * sine) / cosine if cosine > 0.3 else letters * size / 2)
        x, y = (box[0] + box[2] - width) / 2, (box[1] + box[3] - height) / 2
        return self._shape(x, y, width, height, "rect", "<a:noFill/>", paragraphs, round(math.degrees(angle) % 360 * 60000))

    # ---------- Tables and boxes ----------

    def _table(self, edges, rows, left):
        """Rows are lists of (height, cells), and cells are (columns, borders, fill, joined, xml)."""
        widths = [max(1, twips(b) - twips(a)) for a, b in zip(edges, edges[1:])]
        grid = "".join(f'<w:gridCol w:w="{width}"/>' for width in widths)
        parts = []
        for height, cells in rows:
            column, inside = 0, []
            for columns, borders, fill, joined, xml in cells:
                settings = f'<w:tcW w:w="{sum(widths[column:column + columns])}" w:type="dxa"/>'
                settings += f'<w:gridSpan w:val="{columns}"/>' if columns > 1 else ""
                settings += {"start": '<w:vMerge w:val="restart"/>', "rest": "<w:vMerge/>"}.get(joined, "")
                settings += f"<w:tcBorders>{borders}</w:tcBorders>" if borders else ""
                settings += f'<w:shd w:val="clear" w:color="auto" w:fill="{shade(fill)}"/>' if fill else ""
                inside.append(f"<w:tc><w:tcPr>{settings}</w:tcPr>{xml}</w:tc>")
                column += columns
            parts.append(f'<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="{max(1, twips(height))}" w:hRule="atLeast"/></w:trPr>{"".join(inside)}</w:tr>')
        zero = "".join(f'<w:{side} w:w="0" w:type="dxa"/>' for side in ("top", "left", "bottom", "right"))
        return Block(
            "table",
            f'<w:tbl><w:tblPr><w:tblW w:w="{sum(widths)}" w:type="dxa"/><w:tblInd w:w="{twips(edges[0] - left)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar>{zero}</w:tblCellMar></w:tblPr>'
            f"<w:tblGrid>{grid}</w:tblGrid>{''.join(parts)}</w:tbl>",
        )

    def _cell(self, flow, x0, x1, y0, y1, right=False):
        """What a cell holds. When it is a little too high, it moves up, so that the row does not grow."""
        marks = self.count, self.written, Counter(self.looks)
        blocks, end = self.flow(flow, x0, x1, y0, right)
        if end > y1 and flow:
            self.written, self.looks = marks[1], marks[2]
            blocks, end = self.flow(flow, x0, x1, y0 + end - y1, right)
        if not blocks or blocks[-1].kind == "table":
            blocks.append(self.gap(1))
        return "".join(block.write() for block in blocks)

    @staticmethod
    def _border(side, rule):
        return f'<w:{side} w:val="single" w:sz="{max(2, min(48, round(rule.width * 8)))}" w:space="0" w:color="{shade(rule.color)}"/>'

    def table(self, part, left):
        table = part.table
        level = [rule for rule in part.rules if rule.y1 - rule.y0 < 1]
        upright = [rule for rule in part.rules if rule.x1 - rule.x0 < 1]

        def drawn(rules, place, start, end, across):
            covered, found = 0, None
            for rule in rules:
                at, a, b = (rule.y0, rule.x0, rule.x1) if across else (rule.x0, rule.y0, rule.y1)
                shared = min(b, end) - max(a, start)
                if abs(at - place) < 2.6 and shared > 0:
                    covered, found = covered + shared, found or rule
            return found if covered > 0.5 * (end - start) else None

        rows = []
        for row in range(table.rows):
            cells, column = [], 0
            while column < len(table.edges) - 1:
                cell = part.own.get((row, column))
                if cell is None:
                    cells.append((1, "", None, "", self.gap(1).write()))
                    column += 1
                    continue
                borders = ""
                for side, rules, place, start, end in (
                    ("top", level, cell.y0, cell.x0, cell.x1), ("left", upright, cell.x0, cell.y0, cell.y1),
                    ("bottom", level, cell.y1, cell.x0, cell.x1), ("right", upright, cell.x1, cell.y0, cell.y1),
                ):  # fmt: skip
                    rule = drawn(rules, place, start, end, side in ("top", "bottom"))
                    borders += self._border(side, rule) if rule else ""
                if cell.row == row:
                    xml = self._cell(cell.flow, cell.x0, cell.x1, cell.y0 + 0.5, cell.y1 - 0.5, cell.right)
                    cells.append((cell.columns, borders, cell.fill, "start" if cell.rows > 1 else "", xml))
                else:
                    cells.append((cell.columns, borders, cell.fill, "rest", self.gap(1).write()))
                column = cell.column + cell.columns
            rows.append((table.tops[row + 1] - table.tops[row], cells))
        return self._table(table.edges, rows, left)

    def frame(self, part, left):
        borders = "".join(self._border(side, part) for side in ("top", "left", "bottom", "right")) if part.color else ""
        xml = self._cell(part.flow, part.x0, part.x1, part.y0 + 0.5, part.y1 - 0.5)
        return self._table([part.x0, part.x1], [(part.y1 - part.y0, [(1, borders, part.fill, "", xml)])], left)

    def grid(self, row, left):
        starts = [cell[0] for cell in row.parts]
        edges = starts + [row.parts[-1][1]]
        # Text may need a little more room than it had.
        edges[-1] += 4
        cells = [(1, "", None, "", self._cell(flow, x0, x1, row.y0, row.y1)) for x0, x1, flow in row.parts]
        return self._table(edges, [(row.y1 - row.y0, cells)], left)

    # ---------- Everything in its order ----------

    def flow(self, nodes, left, right, y, sure_right=False):
        blocks = []

        def leave(to):
            """Makes room before a table, which cannot have a distance of its own."""
            nonlocal y
            space = to - y
            if not blocks or blocks[-1].kind == "table":
                if blocks or space > 1:
                    blocks.append(self.gap(1 if blocks and space < 1 else space))
                    y += max(1, space)
            elif space > 0:
                blocks[-1].after = space
                y += space

        for node in nodes:
            if isinstance(node, Paragraph):
                block, y = self.paragraph(node.lines, left, right, node.right, y, sure_right and len(node.lines) == 1)
            elif node.kind == "tabs":
                block, y = self.tabs(node.parts, left, right, y)
            elif node.kind == "figure":
                block, y = self.figure(node, left, right, y)
            elif node.kind == "rule":
                before = max(0, node.y0 - y)
                line = f'<w:pBdr><w:top w:val="single" w:sz="{max(2, min(48, round(node.width * 8)))}" w:space="0" w:color="{shade(node.color)}"/></w:pBdr>'
                block = Block("paragraph", f'<w:p>{self._properties(self._exact(1), node.x0 - left, 0, right - node.x1, extra=line)}<w:r><w:rPr><w:sz w:val="2"/></w:rPr></w:r></w:p>', before)
                y += before + 1
            else:
                leave(node.y0)
                block = self.table(node, left) if node.kind == "table" else self.frame(node, left) if node.kind == "frame" else self.grid(node, left)
                y = max(y, node.y1) if y <= node.y0 + 1 else y + node.y1 - node.y0
                if node.kind == "table":
                    # The lines of a table take a little room as well.
                    y += 0.1 * node.table.rows
            blocks.append(block)
        return blocks, y

    def _section(self, page, top, left, right, columns, first):
        """The settings of a part of the page. In Word they stand at the end of that part."""
        kind = "nextPage" if first else "continuous"
        inner = ""
        if len(columns) > 1:
            inner = "".join(
                f'<w:col w:w="{twips(x1 - x0)}"' + (f' w:space="{twips(columns[index + 1][0] - x1)}"' if index + 1 < len(columns) else "") + "/>"
                for index, (x0, x1) in enumerate(columns)
            )
            inner = f'<w:cols w:num="{len(columns)}" w:equalWidth="0" w:space="0">{inner}</w:cols>'
        turned = ' w:orient="landscape"' if page.width > page.height else ""
        return (
            f'<w:sectPr><w:type w:val="{kind}"/><w:pgSz w:w="{twips(page.width)}" w:h="{twips(page.height)}"{turned}/>'
            f'<w:pgMar w:top="{twips(max(0, top))}" w:right="{twips(max(0, page.width - right))}" w:bottom="{twips(self.bottom)}" w:left="{twips(max(0, left))}" w:header="0" w:footer="0" w:gutter="0"/>{inner}</w:sectPr>'
        )

    def page_as_text(self, source, page):
        """A page that can be edited like any other text."""
        self.page = source
        first = page.flow[0] if page.flow else None
        top = max(0, first.y0 - 3) if first is not None else 36
        y, sections = top, []
        run = []

        def finish():
            nonlocal y
            if run:
                blocks, y = self.flow(run, page.left, page.right, y)
                sections.append((blocks, page.left, page.right, []))
                run.clear()

        for node in page.flow:
            if node.kind != "columns":
                run.append(node)
                continue
            finish()
            blocks, ends = [], []
            for index, (x0, x1, flow) in enumerate(node.parts):
                if index:
                    blocks.append(self.gap(1, '<w:r><w:br w:type="column"/></w:r>'))
                part, end = self.flow(flow, x0, x1, y + (1 if index else 0))
                blocks += part
                ends.append(end)
            y = max(ends)
            sections.append((blocks, node.parts[0][0], node.parts[-1][1], [(x0, x1) for x0, x1, _ in node.parts]))
        finish()
        if not sections:
            sections = [([], 36, page.width - 36, [])]
        self.bottom = max(0, min(SLACK, page.height - y - 14))
        anchored = self._artwork(source, page)
        blocks = sections[0][0]
        if anchored:
            if not blocks or blocks[0].kind == "table":
                blocks.insert(0, self.gap(1))
            at = blocks[0].xml.index("</w:pPr>") + len("</w:pPr>")
            blocks[0].xml = blocks[0].xml[:at] + anchored + blocks[0].xml[at:]
        done = []
        for index, (blocks, left, right, columns) in enumerate(sections):
            if not blocks or blocks[-1].kind == "table":
                blocks.append(self.gap(1))
            blocks[-1].section = self._section(page, top, left, right, columns, index == 0)
            done += blocks
        return done, y

    def _artwork(self, source, page):
        parts = []
        if page.behind:
            bare = without_text(self.document, source.number)
            for part in page.behind:
                box = pymupdf.Rect(part.box) & source.rect
                if part.kind == "box" and part.color is None:
                    parts.append(self._shape(*box.tl, box.width, box.height, "rect", f'<a:solidFill><a:srgbClr val="{shade(part.fill)}"/></a:solidFill><a:ln><a:noFill/></a:ln>', behind=True))
                else:
                    parts.append(self.placed_picture(draw(bare[0], box), box))
        parts += [self.stroke(rule) for rule in page.strokes if rule.color is not None]
        parts += [self.placed_text([line], direction, box) for line, direction, box in page.turned]
        return "".join(parts)

    def page_with_boxes(self, source, page, lines):
        """A page whose parts lie on top of each other. The text stays in boxes at its place, above a picture of the rest."""
        self.page, self.bottom = source, 0
        content = ""
        if not page.scanned and (source.get_cdrawings() or source.get_images() or any(kind == "fill-shade" for kind, *_ in source.get_bboxlog())):
            content = self.placed_picture(draw(without_text(self.document, source.number)[0]), source.rect)
        groups = []
        for line in sorted(lines, key=lambda line: (line.base, line.x0)):
            for group in reversed(groups[-40:]):
                last = group[-1]
                step = line.base - last.base
                if abs(line.x0 - last.x0) < 2 and abs(line.size - last.size) < 0.5 and max(line.tallest, last.tallest) < 1.2 * line.size and 0.8 * line.size < step < 1.6 * line.size and (len(group) < 2 or abs(step - last.base + group[-2].base) < 0.6):
                    group.append(line)
                    break
            else:
                groups.append([line])
        content += "".join(self.placed_text(group, (1, 0), None) for group in groups)
        content += "".join(self.placed_text([line], direction, box) for line, direction, box in page.turned)
        return self._single(page, content)

    def page_as_picture(self, source, page):
        self.bottom = 0
        return self._single(page, self.placed_picture(draw(source), source.rect))

    def _single(self, page, content):
        block = self.gap(1, content)
        block.section = self._section(page, 20, 20, page.width - 20, [], True)
        return [block]

    def add(self, number):
        """Reads and writes one page. Says how it went."""
        source = self.document[number]
        looks = Counter(self.looks)
        try:
            return self._add(source)
        except MemoryError:
            raise
        except Exception:
            # One strange page must not stop the whole file.
            self.looks = looks
            return self.page_as_picture(source, Page(source.rect.width, source.rect.height)), "picture"

    def _add(self, source):
        page = read_page(source)
        if page.scanned:
            self.scanned.append(source.number + 1)
        looks = Counter(self.looks)
        plain = source.get_text()
        if plain.count("\ufffd") > 0.1 * max(1, len(plain)):
            return self.page_as_picture(source, page), "picture"
        self.written = 0
        try:
            blocks, end = self.page_as_text(source, page)
            wanted = page.letters - page.pictured
            fine = self.written >= 0.985 * wanted - 3 and end < page.height + 2 and not page.tangled
        except MemoryError:
            raise
        except Exception:
            fine = False
        if fine:
            return blocks, "text"
        self.looks = looks
        return self.page_with_boxes(source, page, read_lines(source)[0]), "boxes"

    def name_fonts(self):
        """Tells Word which font to take when the computer does not have the one that the PDF used."""
        entries = ""
        kinds = {"Courier New": ("modern", "fixed"), "Times New Roman": ("roman", "variable"), "Arial": ("swiss", "variable")}
        for name, other in self.families.items():
            if name in KNOWN:
                continue
            kind, pitch = kinds[other]
            entries += f'<w:font w:name="{escape(name)}"><w:altName w:val="{other}"/><w:charset w:val="00"/><w:family w:val="{kind}"/><w:pitch w:val="{pitch}"/></w:font>'
        for relation in self.part.rels.values():
            if relation.reltype.endswith("/fontTable"):
                part = relation.target_part
                part._blob = part.blob.decode().replace("</w:fonts>", entries + "</w:fonts>").encode()


def convert(document, target, report):
    writer = Writer(document)
    writer.looks, writer.scanned = Counter(), []
    room = os.path.getsize(document.name)
    count, blocks, ways = len(document), [], {"text": [], "boxes": [], "picture": []}
    for number in range(count):
        done, way = writer.add(number)
        blocks += done
        ways[way].append(number + 1)
        report(90 * (number + 1) / count)
    find_headings(writer.looks, blocks, LEVELS)
    # A page with a wide heading above its columns has more than one section.
    sections = sum(1 for block in blocks if block.section)
    last = blocks[-1]
    ending, last.section = last.section, ""
    text = io.BytesIO()
    text.write(f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document {SPACES}><w:body>'.encode())
    for block in blocks:
        text.write(block.write().encode())
        block.xml = ""
    text.write(f"{ending}</w:body></w:document>".encode())
    finish(writer.part, text.getvalue())
    text.close()
    writer.name_fonts()
    save(writer.book, target, room)
    word = f"{{{NAMES['w']}}}"
    if count_in(target, "word/document", word + "sectPr", word + "p", word + "tbl") != sections:
        return {"problem": "incomplete-result"}
    return {"pages": count, "boxes": ways["boxes"], "pictures": ways["picture"], "scanned": writer.scanned}
