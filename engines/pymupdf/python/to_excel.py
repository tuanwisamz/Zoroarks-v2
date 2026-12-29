"""PDF to Excel: every table becomes a sheet. A table that goes on over several pages stays one table."""

import re

from openpyxl import Workbook, load_workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Border, Font, Side
from openpyxl.utils import get_column_letter

from tables import find_tables

THIN = Side(style="thin", color="999999")
FRAME = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
PLAIN = re.compile(r"\d{1,15}(\.\d+)?")
GROUPED = re.compile(r"\d{1,3}(,\d{3})+(\.\d+)?")
GROUPED_WITH_POINTS = re.compile(r"\d{1,3}(\.\d{3})+,\d+")
SIGNS = {"$": '"$"', "€": '"€"', "£": '"£"', "¥": '"¥"', "RM": '"RM"'}


def as_value(text):
    """Turns "1,200" into a real number that Excel can add up, and keeps how it looked."""
    body, sign, before, after = text.strip(), 1, "", ""
    if body.startswith("(") and body.endswith(")"):
        body, sign = body[1:-1].strip(), -1
    if body[:1] in "-−–" and body[1:]:
        body, sign = body[1:].strip(), -sign
    elif body[:1] == "+":
        body = body[1:]
    for symbol, shown in SIGNS.items():
        if body.startswith(symbol):
            body, before = body[len(symbol) :].strip(), shown
    if body[:1] in "-−" and before:
        body, sign = body[1:].strip(), -sign
    if body.endswith("%"):
        body, after = body[:-1].strip(), "%"
    if GROUPED.fullmatch(body):
        body, thousands = body.replace(",", ""), True
    elif GROUPED_WITH_POINTS.fullmatch(body):
        body, thousands = body.replace(".", "").replace(",", "."), True
    else:
        thousands = False
    # "007" and long card numbers are names, not amounts.
    if not PLAIN.fullmatch(body) or re.match(r"0\d", body) or len(body.replace(".", "")) > 15:
        return text, None
    decimals = len(body.partition(".")[2])
    number = float(body) if decimals else int(body)
    if after:
        number = round(number / 100, decimals + 2)
    shape = ("#,##0" if thousands else "0") + ("." + "0" * decimals if decimals else "") + after
    plain = not (thousands or after or before) and not decimals
    return sign * number, "General" if plain else before + shape


class Sheet:
    def __init__(self, table, page):
        self.first = self.last = page
        self.edges, self.ruled = table.edges, table.ruled
        self.parts = [table]

    def goes_on(self, table, page):
        """Whether this table, at the top of a page, is the rest of the one before."""
        if page != self.last + 1 or len(table.edges) != len(self.edges) or table.ruled != self.ruled:
            return False
        # Without lines, the edges depend on the longest text of each page.
        near = 6 if self.ruled else 15
        return _header(self.parts[0], table) > 0 or all(abs(a - b) < near for a, b in zip(table.edges[:-1], self.edges[:-1]))

    def add(self, table, page):
        self.last = page
        start = _header(self.parts[0], table)
        table.cells = [cell for cell in table.cells if cell.row >= start]
        for cell in table.cells:
            cell.row -= start
        table.rows -= start
        self.parts.append(table)


def _header(first, table):
    """How many rows at the top are the same on both pages. Headings are often repeated."""

    def row(source, number):
        return [(cell.column, cell.text) for cell in source.cells if cell.row == number and cell.text]

    same = 0
    while same < min(first.rows, table.rows) and row(table, same) and row(first, same) == row(table, same):
        same += 1
    return same if same < table.rows else 0


def _title(sheet, used):
    title = f"Page {sheet.first}" if sheet.first == sheet.last else f"Pages {sheet.first}-{sheet.last}"
    number = used[title] = used.get(title, 0) + 1
    return title if number == 1 else f"{title} ({number})"


def _fill(target, table, top):
    for cell in table.cells:
        place = target.cell(top + cell.row, cell.column + 1)
        if cell.text:
            value, shape = as_value(ILLEGAL_CHARACTERS_RE.sub("", cell.text))
            place.value = value
            if shape is None:
                # A text such as "=A1" must not turn into a formula.
                place.data_type = "s"
            else:
                place.number_format = shape
            if cell.bold:
                place.font = Font(bold=True)
            wrap = "\n" in cell.text
            across = "center" if cell.columns > 1 else "right" if cell.right and shape is None else None
            place.alignment = Alignment(horizontal=across, vertical="center" if cell.rows > 1 else "top", wrap_text=wrap)
        if table.ruled:
            for row in range(cell.rows):
                for column in range(cell.columns):
                    target.cell(top + cell.row + row, cell.column + column + 1).border = FRAME
        if cell.rows > 1 or cell.columns > 1:
            target.merge_cells(
                start_row=top + cell.row, start_column=cell.column + 1, end_row=top + cell.row + cell.rows - 1, end_column=cell.column + cell.columns
            )


def _widths(target, tables):
    widths = {}
    for table in tables:
        for number, (left, right) in enumerate(zip(table.edges, table.edges[1:]), start=1):
            longest = max((len(line) for cell in table.cells if cell.column == number - 1 and cell.columns == 1 for line in cell.text.split("\n")), default=0)
            widths[number] = max(widths.get(number, 0), min(60, max(1.15 * longest + 2, (right - left) / 6)))
    for number, width in widths.items():
        target.column_dimensions[get_column_letter(number)].width = round(width, 1)


def convert(document, target, one_sheet, report):
    sheets = []
    count = len(document)
    for number in range(count):
        for index, table in enumerate(find_tables(document[number])):
            if index == 0 and sheets and sheets[-1].goes_on(table, number + 1):
                sheets[-1].add(table, number + 1)
            else:
                sheets.append(Sheet(table, number + 1))
        report(90 * (number + 1) / count)
    if not sheets:
        return {"problem": "no-tables"}
    book = Workbook()
    book.remove(book.active)
    used = {}
    if one_sheet:
        page, top = book.create_sheet("Tables"), 1
        for sheet in sheets:
            page.cell(top, 1, _title(sheet, used)).font = Font(italic=True, color="666666")
            top += 1
            for table in sheet.parts:
                _fill(page, table, top)
                top += table.rows
            top += 1
        _widths(page, [table for sheet in sheets for table in sheet.parts])
    else:
        for sheet in sheets:
            page, top = book.create_sheet(_title(sheet, used)), 1
            for table in sheet.parts:
                _fill(page, table, top)
                top += table.rows
            _widths(page, sheet.parts)
    book.save(target)
    if len(load_workbook(target, read_only=True).sheetnames) != len(book.sheetnames):
        return {"problem": "incomplete-result"}
    return {"pages": count, "tables": len(sheets)}
