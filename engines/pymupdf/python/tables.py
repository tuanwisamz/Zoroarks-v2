"""Finds the tables of a page from its ruling lines and from the position of its words.

PyMuPDF has a table finder too, but it misses tables without lines, puts many rows
into one cell when a table only has lines between its columns, and is much slower.
"""

import re
from bisect import bisect_right
from dataclasses import dataclass, field
from statistics import median

import pymupdf

LINE_WIDTH = 3.0  # Anything thinner than this is a line, not an area.
SNAP = 2.5  # Lines closer together than this are the same line.
PROSE = 28  # Cells with more letters than this are running text.


@dataclass
class Word:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    line: tuple
    level: bool  # Written from left to right, as nearly all text is.
    bold: bool

    def __post_init__(self):
        self.middle = (self.x0 + self.x1) / 2, (self.y0 + self.y1) / 2


@dataclass
class Cell:
    row: int
    column: int
    text: str = ""
    bold: bool = False
    right: bool = False  # Aligned to the right.
    rows: int = 1
    columns: int = 1


@dataclass
class Table:
    box: tuple
    edges: list  # Where each column starts, and where the last one ends.
    rows: int
    ruled: bool
    cells: list = field(default_factory=list)
    tops: list = field(default_factory=list)  # Where each row starts, and where the last one ends.
    coarse: bool = False  # Many cells hold texts that stand apart, so some lines are missing.


def text_of(page, kind, flags):
    """The text of a page. Reading it takes the most time of all, so it is kept for the next question."""
    kept = page.__dict__.setdefault("kept_text", {})
    if flags not in kept:
        kept[flags] = page.get_textpage(flags=flags)
    return page.get_text(kind, textpage=kept[flags])


def turn_page(page, turn=0):
    """Turns the content of a page for good, so that its text must be read again."""
    if turn:
        page.set_rotation(turn)
    page.remove_rotation()
    page.__dict__.pop("kept_text", None)


def read_words(page):
    styles = {}
    for block in text_of(page, "dict", pymupdf.TEXTFLAGS_WORDS)["blocks"]:
        for number, line in enumerate(block.get("lines", ())):
            level = line["dir"][0] > 0.99
            bold = [span["bbox"] for span in line["spans"] if span["flags"] & 16]
            styles[block["number"], number] = level, bold
    words = []
    for x0, y0, x1, y1, text, block, line, _ in text_of(page, "words", pymupdf.TEXTFLAGS_WORDS):
        level, bold = styles.get((block, line), (True, ()))
        middle = (x0 + x1) / 2
        words.append(Word(x0, y0, x1, y1, text, (block, line), level, any(box[0] <= middle <= box[2] for box in bold)))
    return words


def read_rules(page):
    """The horizontal lines as (y, x0, x1), the vertical ones as (x, y0, y1), and points of all other lines."""
    across, down, drawn = [], [], []

    def add(x0, y0, x1, y1):
        if x1 - x0 >= y1 - y0:
            if y1 - y0 <= LINE_WIDTH and x1 - x0 > 5:
                across.append(((y0 + y1) / 2, x0, x1))
        elif x1 - x0 <= LINE_WIDTH and y1 - y0 > 5:
            down.append(((x0 + x1) / 2, y0, y1))

    for path in page.get_cdrawings():
        # White areas are invisible, and often lie behind a table.
        fill = path.get("fill")
        seen = path.get("color") is not None or (fill is not None and min(fill) < 0.97)
        if not seen:
            continue
        x0, y0, x1, y1 = path["rect"]
        if path.get("color") is None and min(x1 - x0, y1 - y0) <= LINE_WIDTH:
            add(x0, y0, x1, y1)
            continue
        for item in path["items"]:
            if item[0] == "l" and path.get("color") is not None:
                (ax, ay), (bx, by) = item[1], item[2]
                if abs(ax - bx) < 1 or abs(ay - by) < 1:
                    add(min(ax, bx), min(ay, by), max(ax, bx), max(ay, by))
                else:
                    drawn.append((ax, ay))
            elif item[0] == "c":
                drawn.append(item[1])
            elif item[0] == "re":
                x0, y0, x1, y1 = item[1]
                x0, x1, y0, y1 = min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1)
                if x1 - x0 <= LINE_WIDTH or y1 - y0 <= LINE_WIDTH:
                    add(x0, y0, x1, y1)
                elif path.get("color") is not None:
                    add(x0, y0, x1, y0), add(x0, y1, x1, y1), add(x0, y0, x0, y1), add(x1, y0, x1, y1)
    return _join(across), _join(down), drawn


def _join(rules):
    """Joins the pieces of one line. Many programs draw a separate piece for each cell."""
    joined = []
    for place, start, end in sorted(rules):
        near = (other for other in reversed(joined) if place - other[0] <= SNAP and start <= other[2] + SNAP and end >= other[1] - SNAP)
        other = next(near, None)
        if other:
            other[1], other[2] = min(other[1], start), max(other[2], end)
        else:
            joined.append([place, start, end])
    return joined


def _places(values):
    places = []
    for value in sorted(values):
        if not places or value - places[-1] > SNAP:
            places.append(value)
    return places


def _groups(across, down):
    """Lines that touch each other belong to one table."""
    items = [("h", rule) for rule in across] + [("v", rule) for rule in down]
    parent = list(range(len(items)))

    def root(index):
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    for i, (y, x0, x1) in enumerate(across):
        for j, (x, y0, y1) in enumerate(down):
            if x0 - SNAP <= x <= x1 + SNAP and y0 - SNAP <= y <= y1 + SNAP:
                parent[root(i)] = root(len(across) + j)
    groups = {}
    for index, item in enumerate(items):
        groups.setdefault(root(index), []).append(item)
    for group in groups.values():
        yield [rule for kind, rule in group if kind == "h"], [rule for kind, rule in group if kind == "v"]


def _covered(rules, place, start, end):
    """Whether a line runs along this side of a cell."""
    middle = (start + end) / 2
    return any(abs(rule[0] - place) <= SNAP and rule[1] - SNAP <= middle <= rule[2] + SNAP for rule in rules)


def _text_rows(words):
    """Groups words that stand beside each other."""
    rows = []
    for word in sorted(words, key=lambda word: word.middle[1]):
        for row in reversed(rows[-3:]):
            overlap = min(row["y1"], word.y1) - max(row["y0"], word.y0)
            if overlap > 0.5 * min(row["y1"] - row["y0"], word.y1 - word.y0):
                row["words"].append(word)
                break
        else:
            rows.append({"y0": word.y0, "y1": word.y1, "words": [word]})
    for row in rows:
        row["words"].sort(key=lambda word: word.x0)
    return rows


def _write(words):
    """The text of one cell. Each row of words becomes a line."""
    level = [word for word in words if word.level]
    if len(level) < len(words):
        return " ".join(word.text for word in words)
    return "\n".join(" ".join(word.text for word in row["words"]) for row in _text_rows(level))


def _aligned_right(words, x0, x1):
    left, right = min(word.x0 for word in words) - x0, x1 - max(word.x1 for word in words)
    return right < 6 and left > right + 6


def _ruled(across, down, words):
    xs = _places([rule[0] for rule in down] + [value for rule in across for value in rule[1:]])
    ys = _places([rule[0] for rule in across] + [value for rule in down for value in rule[1:]])
    if len(xs) < 3 or len(ys) < 2:
        return None
    inside = [word for word in words if xs[0] <= word.middle[0] <= xs[-1] and ys[0] <= word.middle[1] <= ys[-1]]
    if not inside:
        return None
    drawn = set(xs)
    xs = _hidden_columns(inside, xs)
    columns, lines = len(xs) - 1, []
    # A part without row lines can still hold many rows of text.
    for top, bottom in zip(ys, ys[1:]):
        band = [word for word in inside if word.level and top <= word.middle[1] < bottom]
        lines.append(top)
        lines += _hidden_rows(band, xs, down, top, bottom)
    lines.append(ys[-1])
    real = set(ys)
    rows = len(lines) - 1

    bands = [[] for _ in range(rows)]
    for word in inside:
        bands[_place(lines, word.middle[1])].append(word)

    def joins(row, column):
        """Whether the cells on both sides of this column line are one cell."""
        top, bottom, x = lines[row], lines[row + 1], xs[column]
        if _covered(down, x, top, bottom):
            return False
        left = max((xs[i] for i in range(column) if _covered(down, xs[i], top, bottom)), default=xs[0])
        right = min((xs[i] for i in range(column + 1, len(xs)) if _covered(down, xs[i], top, bottom)), default=xs[-1])
        near = [word for word in bands[row] if left <= word.middle[0] <= right]
        before = [word.x1 for word in near if word.middle[0] < x]
        after = [word.x0 for word in near if word.middle[0] >= x]
        if before and after:
            return min(after) - max(before) < (0.6 if x in drawn else 0.3) * max(word.y1 - word.y0 for word in near)
        # A row that we found ourselves has no lines at all, so an empty cell is just empty.
        return top in real and bottom in real

    # Cells without a line between them are one cell.
    owner = {}
    for row in range(rows):
        for column in range(columns):
            if (row, column) in owner:
                continue
            wide = 1
            while column + wide < columns and (row, column + wide) not in owner and joins(row, column + wide):
                wide += 1
            tall = 1
            while (
                row + tall < rows
                and lines[row + tall] in real
                and not any(_covered(across, lines[row + tall], xs[c], xs[c + 1]) for c in range(column, column + wide))
                and all(
                    (row + tall, c) not in owner and (c == column or not _covered(down, xs[c], lines[row + tall], lines[row + tall + 1]))
                    for c in range(column, column + wide)
                )
            ):
                tall += 1
            for r in range(row, row + tall):
                for c in range(column, column + wide):
                    owner[r, c] = (row, column, tall, wide)
    held = {}
    for word in inside:
        place = _place(lines, word.middle[1]), _place(xs, word.middle[0])
        held.setdefault(owner[place], []).append(word)
    cells, glued = [], 0
    for row, column, tall, wide in sorted(set(owner.values())):
        found = held.get((row, column, tall, wide), [])
        cell = Cell(row, column, rows=tall, columns=wide)
        if found:
            cell.text, cell.bold = _write(found), all(word.bold for word in found)
            cell.right = _aligned_right(found, xs[column], xs[column + wide])
            glued += any(len(_segments(line)) > 1 for line in _text_rows(found))
        cells.append(cell)
    full = sum(1 for cell in cells if cell.text)
    header = [cell for cell in cells if cell.row == 0]
    # Charts have lines as well, but hardly any text between them. An empty form still has a header.
    if full < 2 or all(cell.columns == columns or cell.column > 0 and not cell.text for cell in cells) or full < 0.35 * len(cells) and sum(1 for cell in header if cell.text) < 0.6 * len(header):
        return None
    return Table((xs[0], ys[0], xs[-1], ys[-1]), xs, rows, True, cells, lines, glued > 0.25 * full)


def _place(edges, value):
    """Between which two edges a value lies."""
    return min(max(bisect_right(edges, value) - 1, 0), len(edges) - 2)


def _hidden_columns(inside, xs):
    """Several columns can share one frame."""
    edges = [xs[0]]
    for left, right in zip(xs, xs[1:]):
        rows = _text_rows([word for word in inside if word.level and left <= word.middle[0] < right])
        for row in rows:
            row["parts"] = _segments(row)
        pairs = [row for row in rows if len(row["parts"]) > 1]
        if len(pairs) >= 3 and len(pairs) > 0.3 * len(rows):
            columns = _columns(pairs)
            edges += [(before[1] + after[0]) / 2 for before, after in zip(columns, columns[1:])]
        edges.append(right)
    return edges


def _hidden_rows(band, xs, down, top, bottom):
    rows = _text_rows(band)
    if len(rows) < 2:
        return []
    columns = [[] for _ in xs[1:]]
    for row in rows:
        for column in range(len(columns)):
            held = [word.text for word in row["words"] if xs[column] <= word.middle[0] < xs[column + 1]]
            if held:
                columns[column].append(" ".join(held))
    # Long text that wraps fills one or two columns. Real rows fill most of them about equally often.
    everywhere = all(len(column) == len(rows) for column in columns)
    numbers = sum(1 for column in columns if column and all(_NUMBER.match(text) for text in column))
    several = sum(1 for column in columns if len(column) >= 0.35 * len(rows)) >= min(3, len(columns))
    if not (everywhere and (len(rows) > 2 or 2 * numbers >= len(columns)) or len(rows) > 3 and several):
        return []
    return [(above["y1"] + below["y0"]) / 2 for above, below in zip(rows, rows[1:])]


_NUMBER = re.compile(r"^[($€£¥+\-−–]*\d[\d.,]*[%)]*$")


def _segments(row):
    """Splits a row of words where the space is wider than between words."""
    parts = []
    for word in row["words"]:
        height = word.y1 - word.y0
        if parts:
            gap = word.x0 - parts[-1][-1].x1
            numbers = _NUMBER.match(word.text) and _NUMBER.match(parts[-1][-1].text)
            if gap < (0.3 if numbers else 0.75) * height and (gap < 0.2 * height or word.line == parts[-1][-1].line):
                parts[-1].append(word)
                continue
        parts.append([word])
    return parts


def _spans_columns(part, rows):
    one = several = 0
    left, right = part[0] + 1, part[1] - 1
    for row in rows:
        below = sum(1 for x0, x1 in row if x1 > left and x0 < right)
        one += below == 1
        several += below > 1
    return several >= 2 and several > 0.4 * one


def _columns(rows):
    """Finds the empty strips between the texts. What lies between the strips are the columns."""
    spans = [[(part[0].x0, max(word.x1 for word in part)) for part in row["parts"]] for row in rows]
    # A heading can stand above several columns, so it says nothing about where one column ends.
    single = [part for row in spans for part in row if not _spans_columns(part, spans)]
    events = sorted([(x0, 1) for x0, _ in single] + [(x1, -1) for _, x1 in single], key=lambda event: (event[0], -event[1]))
    cores, depth, start = [], 0, None
    for x, change in events:
        if depth == 0:
            start = x
        depth += change
        if depth == 0:
            cores.append([start, x])
    joined = []
    for core in cores:
        if joined and core[0] - joined[-1][1] < 1:
            joined[-1][1] = core[1]
        else:
            joined.append(core)
    return joined


_BULLET = re.compile(r"^([•◦▪‣·\-–—*\uf000-\uf0ff]|\(?[0-9a-zA-Z]{1,3}[.)]|\[\d+\])$")
_LEADER = re.compile(r"(\. ?){5,}")


def _split_at(part, columns):
    """Splits neighbours that stand so close together that they looked like one text."""
    pieces = [[part[0]]]
    for before, word in zip(part, part[1:]):
        gap, height = word.x0 - before.x1, word.y1 - word.y0
        strip = any(left[1] - 0.5 * height <= (before.x1 + word.x0) / 2 <= right[0] + 0.5 * height for left, right in zip(columns, columns[1:]))
        different = bool(_NUMBER.match(before.text)) != bool(_NUMBER.match(word.text))
        if strip and (gap > 0.3 * height or word.line != before.line or different and gap > 0.1 * height):
            pieces.append([word])
        else:
            pieces[-1].append(word)
    return pieces


def _unruled(rows, page_width):
    """Reads rows of text without lines around them as a table, or returns what to look at next."""
    columns = _columns(rows)
    if len(columns) < 2:
        return None, []
    grid = []
    for row in rows:
        line = []
        for part in [piece for part in row["parts"] for piece in _split_at(part, columns)]:
            x0, x1 = part[0].x0, max(word.x1 for word in part)
            touched = [i for i, core in enumerate(columns) if min(x1, core[1]) - max(x0, core[0]) > 0.5]
            if not touched:
                touched = [min(range(len(columns)), key=lambda i: abs((columns[i][0] + columns[i][1]) / 2 - (x0 + x1) / 2))]
            line.append((touched[0], touched[-1], part))
        grid.append(line)
    sizes = [[len(_write(part)) for line in grid for first, last, part in line if first == last == index] or [0] for index in range(len(columns))]
    prose = [index for index, size in enumerate(sizes) if median(size) > PROSE and columns[index][1] - columns[index][0] > 0.25 * page_width]
    if prose and (len(prose) > 1 or len(columns) == 2 or len(rows) > 6 and prose[0] in (0, len(columns) - 1) and median(sizes[prose[0]]) > 1.5 * PROSE):
        # This is a page with columns of text. A table can still stand in one of the other columns.
        return None, [[columns[index][0], columns[index][1]] for index in range(len(columns)) if index not in prose]
    if sum(1 for line in grid if len(line) > 1) < 0.6 * len(grid):
        return None, []
    first = [_write(part) for line in grid for a, _, part in line if a == 0]
    if len(columns) == 2 and first and sum(1 for text in first if _BULLET.match(text)) > 0.5 * len(first):
        return None, []
    everything = " ".join(_write(part) for line in grid for *_, part in line)
    if _LEADER.search(everything):
        return None, []
    edges = [columns[0][0]] + [(left[1] + right[0]) / 2 for left, right in zip(columns, columns[1:])] + [columns[-1][1]]
    cells = []
    for number, line in enumerate(grid):
        taken = {}
        for first_column, last_column, part in line:
            if first_column in taken:
                cell = taken[first_column]
                cell.text += " " + _write(part)
                continue
            cell = Cell(number, first_column, _write(part), all(word.bold for word in part), columns=last_column - first_column + 1)
            for column in range(first_column, last_column + 1):
                if column in taken:
                    cell.columns = column - first_column
                    break
                taken[column] = cell
            cell.right = cell.columns == 1 and _aligned_right(part, columns[first_column][0], columns[first_column][1])
            cells.append(cell)
    words = [word for row in rows for word in row["words"]]
    box = (min(w.x0 for w in words), rows[0]["y0"], max(w.x1 for w in words), rows[-1]["y1"])
    tops = [box[1]] + [(above["y1"] + below["y0"]) / 2 for above, below in zip(rows, rows[1:])] + [box[3]]
    return Table(box, edges, len(rows), False, cells, tops), []


def _search(words, page_width, depth=0):
    rows = _text_rows(words)
    for row in rows:
        row["parts"] = _segments(row)
    runs, run = [], []
    prose = [len(row["parts"]) == 1 and sum(len(word.text) for word in row["words"]) > PROSE for row in rows]
    for index, row in enumerate(rows):
        height = row["y1"] - row["y0"]
        # Two lines of running text below each other are the title of the next table.
        title = prose[index] and (index > 0 and prose[index - 1] or index + 1 < len(rows) and prose[index + 1])
        if title or run and row["y0"] - run[-1]["y1"] > 1.6 * height:
            runs.append(run)
            run = []
        if not title:
            run.append(row)
    runs.append(run)
    for run in runs:
        # Titles and notes above and below have only one part.
        while run and len(run[0]["parts"]) < 2:
            run = run[1:]
        while run and len(run[-1]["parts"]) < 2:
            run = run[:-1]
        if len(run) < 3:
            continue
        table, others = _unruled(run, page_width)
        if table:
            yield table
        elif depth < 2:
            for x0, x1 in others:
                part = [word for row in run for word in row["words"] if x0 - 1 <= word.middle[0] <= x1 + 1]
                yield from _search(part, page_width, depth + 1)


def find_tables(page):
    """All tables of a page, from top to bottom."""
    _upright(page)
    words = read_words(page)
    across, down, drawn = read_rules(page)
    tables, charts = [], []
    for rows, columns in _groups(across, down):
        if len(rows) < 2 or len(columns) < 2:
            continue
        box = (min(rule[1] for rule in rows), min(rule[1] for rule in columns), max(rule[2] for rule in rows), max(rule[2] for rule in columns))
        if sum(1 for point in drawn if _holds(box, point)) > 8:
            # A chart has lines too, with numbers around it.
            charts.append((box[0] - 25, box[1] - 5, box[2] + 25, box[3] + 25))
            continue
        table = _ruled(rows, columns, words)
        if table:
            tables.append(_finer(table, words, page.rect.width))
    # A table inside a cell of another one is part of that cell.
    tables = [t for t in tables if not any(o is not t and _inside(t.box, o.box) for o in tables)]
    free = [word for word in words if word.level and not any(_holds(table.box, word.middle) for table in tables) and not any(_holds(box, word.middle) for box in charts)]
    if free:
        tables += _search(free, page.rect.width)
    return sorted(tables, key=lambda table: (table.box[1], table.box[0]))


def _finer(table, words, page_width):
    """Many printed tables have only a few lines. Then the position of the words says more than the lines."""
    if not table.coarse:
        return table
    rows = _text_rows([word for word in words if word.level and _holds(table.box, word.middle)])
    for row in rows:
        row["parts"] = _segments(row)
    other, _ = _unruled(rows, page_width)
    return other if other and len(other.edges) > len(table.edges) else table


def _upright(page):
    """Turns the page so that most of its text can be read from left to right."""
    if page.rotation:
        turn_page(page)
    turns = {(1, 0): 0, (0, -1): 90, (-1, 0): 180, (0, 1): 270}
    letters = dict.fromkeys(turns, 0)
    for block in text_of(page, "dict", pymupdf.TEXTFLAGS_WORDS)["blocks"]:
        for line in block.get("lines", ()):
            direction = tuple(round(value) for value in line["dir"])
            if direction in letters:
                letters[direction] += sum(len(span["text"]) for span in line["spans"])
    most = max(letters, key=letters.get)
    # Names along the axis of a chart do not make a sideways page.
    turn = turns[most] if letters[1, 0] < 0.25 * letters[most] else 0
    if turn:
        turn_page(page, turn)


def _inside(inner, outer):
    return outer[0] - 1 <= inner[0] and outer[1] - 1 <= inner[1] and inner[2] <= outer[2] + 1 and inner[3] <= outer[3] + 1


def _holds(box, point):
    return box[0] - 1 <= point[0] <= box[2] + 1 and box[1] - 1 <= point[1] <= box[3] + 1
