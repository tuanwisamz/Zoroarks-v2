"""PDF to Markdown: headings, paragraphs, lists and tables as plain text with a few signs."""

import re
from collections import Counter

from fonts import stand_in
from layout import MARKS, Paragraph, find_headings, hyphen, look_of, read_page, vocabulary

LEVELS = 5
NUMBER = re.compile(r"^(\d{1,3})[.)]$")
PAGE_NUMBER = re.compile(r"^\W*(page|seite|halaman|muka surat)?\W*(\d{1,4}|[ivxl]{1,6})\W*((of|/|von|dari|daripada)\W*\d{1,4})?\W*$", re.I)
LEADER = re.compile(r"\s*(?:\.\s?){4,}\s*")


class Block:
    def __init__(self, kind, text, node=None, look=None, plain="", left=0.0):
        self.kind, self.text, self.node, self.look, self.left = kind, text, node, look, left
        self.plain, self.level = plain, None


class HeadingView:
    """What find_headings needs to know about a block."""

    def __init__(self, block):
        self.block, self.look, self.text, self.level = block, block.look, block.plain, None


def escape(text):
    text = re.sub(r"([\\`*])", r"\\\1", text)
    # Signs that only mean something at certain places stay as they are everywhere else.
    text = re.sub(r"(?<![^\W_])_|_(?![^\W_])", r"\\_", text)
    text = re.sub(r"<(?=[a-zA-Z/!])", r"\\<", text)
    return re.sub(r"\](?=\()", r"\\]", text)


def at_start(text):
    """The first sign of a line can turn it into a heading, list or quote by accident."""
    text = re.sub(r"^([#>+\-])(?=\s|$|#)", r"\\\1", text)
    return re.sub(r"^(\d+)([.)])(?=\s)", r"\1\\\2", text)


def is_code(span):
    return stand_in(span.font, span.flags) == "Courier New"


def written(lines, words, plain_only=False):
    """The text of some lines with signs for bold, italic and links."""
    pieces = []
    for number, line in enumerate(lines):
        for span in line.spans:
            text = span.text.replace("\ufffc", _formula_text(span))
            level = not span.place
            pieces.append([text, span.bold and level, span.italic and level, span.link, span.place, is_code(span)])
        if number + 1 < len(lines):
            broken = hyphen(line, lines[number + 1], words)
            if broken == "drop":
                pieces[-1][0] = pieces[-1][0].rstrip("-\u00ad")
            elif broken is None:
                pieces.append([" ", *pieces[-1][1:]])
    joined = []
    for piece in pieces:
        if joined and (joined[-1][1:] == piece[1:] or not piece[0].strip()):
            joined[-1][0] += piece[0]
        else:
            joined.append(piece)
    if plain_only:
        return re.sub(r"\s+", " ", "".join(piece[0] for piece in joined)).strip()
    # A heading is bold anyway, and so is a paragraph that is completely italic.
    result = ""
    for text, bold, italic, link, place, code in joined:
        body = text.strip()
        if not body:
            result += " " if text else ""
            continue
        before, after = " " * text[:1].isspace(), " " * text[-1:].isspace()
        body = re.sub(r"\s+", " ", body)
        if code and "`" not in body:
            body = f"`{body}`"
        else:
            body = escape(body)
        if place and len(body) <= 12:
            body = f"<sup>{body}</sup>" if place > 0 else f"<sub>{body}</sub>"
        if any(letter.isalnum() for letter in body) and not code:
            body = f"***{body}***" if bold and italic else f"**{body}**" if bold else f"*{body}*" if italic else body
        if link:
            body = f"[{body}](<{link}>)" if re.search(r"[\s()]", link) else f"[{body}]({link})"
        # Bold text only works with a space or a sign around it.
        if result and result[-1].isalnum() and not before and body[0] == "*":
            body = body.strip("*")
        elif result.endswith("*") and not before and body[0].isalnum():
            result = re.sub(r"(\*+)([^*]+)\1$", r"\2", result)
        result += before + body + after
    return re.sub(r" {2,}", " ", result).strip()


def _formula_text(span):
    return f" {span.words} " if getattr(span, "words", "") else " "


def _table(table, words):
    """A table as Markdown can show it. A merged cell keeps its text in its first field."""
    columns = len(table.edges) - 1
    rows = [[""] * columns for _ in range(table.rows)]
    right = Counter()
    filled = Counter()
    for cell in table.cells:
        parts = [part for part in (_inline(node, words) for node in cell.flow) if part]
        text = "<br>".join(parts).replace("|", "\\|")
        rows[cell.row][cell.column] = text
        if text and cell.columns == 1 and cell.row:
            filled[cell.column] += 1
            right[cell.column] += cell.right
    rows = [row for row in rows if any(row)]
    used = [column for column in range(columns) if any(row[column] for row in rows)]
    if not rows or len(used) < 2:
        return "\n\n".join(text for row in rows for text in row if text)
    marks = ["--:" if filled[column] and right[column] > 0.6 * filled[column] else "---" for column in used]
    lines = ["| " + " | ".join(row[column] for column in used) + " |" for row in rows]
    return "\n".join([lines[0], "| " + " | ".join(marks) + " |", *lines[1:]])


def _inline(node, words):
    """Something inside a table cell, on one line."""
    if isinstance(node, Paragraph):
        return written(node.lines, words).replace("\t", " ")
    if node.kind == "tabs":
        return written(node.parts, words)
    if node.kind == "figure":
        return _formula(node)
    if node.kind == "frame":
        return " ".join(filter(None, (_inline(part, words) for part in node.flow)))
    if node.kind in ("grid", "columns"):
        return " ".join(filter(None, (_inline(part, words) for _, _, flow in node.parts for part in flow)))
    return ""


def _formula(node):
    if not node.formula:
        return ""
    lines = sorted(node.inside, key=lambda line: (line.x0, line.base))
    return escape(" ".join(line.text.strip() for line in lines))


def _flow(nodes, words, blocks, looks):
    for node in nodes:
        if isinstance(node, Paragraph):
            look = look_of(node.lines)
            looks[look] += sum(line.length for line in node.lines)
            plain = written(node.lines, words, True)
            code = all(is_code(span) for line in node.lines for span in line.spans if span.text.strip())
            first = node.lines[0]
            blocks.append(Block("code" if code else "text", "", node, look, plain, first.x0))
        elif node.kind == "tabs":
            for line in node.parts:
                looks[round(line.size * 2) / 2, False] += line.length
            text = " ".join(written([line], words) for line in node.parts)
            blocks.append(Block("tabs", text, node, None, " ".join(line.text for line in node.parts)))
        elif node.kind == "table":
            blocks.append(Block("table", _table(node.table, words)))
        elif node.kind == "figure":
            text = _formula(node)
            if text:
                blocks.append(Block("formula", text))
        elif node.kind == "frame":
            _flow(node.flow, words, blocks, looks)
        elif node.kind in ("grid", "columns"):
            for _, _, flow in node.parts:
                _flow(flow, words, blocks, looks)


def _without_running_heads(pages):
    """Leaves out page numbers, and texts that stand at the top or bottom of most pages."""

    def edges(blocks):
        return {id(block): block for block in blocks[:2] + blocks[-3:]}.values()

    def shape(block):
        return re.sub(r"\d+", "#", block.plain.lower()).strip()

    seen = Counter(text for blocks in pages for text in {shape(block) for block in edges(blocks) if block.plain})
    numbered = sum(1 for blocks in pages if any(PAGE_NUMBER.match(block.plain) for block in edges(blocks) if block.plain))
    for blocks in pages:
        for block in list(edges(blocks)):
            text = block.plain
            often = len(pages) >= 3 and seen[shape(block)] >= max(3, 0.3 * len(pages)) and len(text) < 120
            number = PAGE_NUMBER.match(text) and (len(pages) == 1 or numbered >= 0.5 * len(pages))
            if text and (often or number) and block.kind in ("text", "tabs"):
                blocks.remove(block)


def _code(blocks):
    """Lines of a program, with their spaces at the start."""
    lines = [line for block in blocks for line in block.node.lines]
    left = min(line.x0 for line in lines)
    width = max(0.1, lines[0].size * 0.6)
    fence = "```"
    return fence + "\n" + "\n".join(" " * round((line.x0 - left) / width) + line.text.replace("\t", " ") for line in lines) + "\n" + fence


def _list_mark(first):
    """The sign before an entry of a list, or None."""
    if first.hang is None or "\t" not in first.text:
        return None
    mark = first.text.split("\t")[0].strip()
    # A tick says more than a dot, so it stays.
    if mark in MARKS.replace("✓", "") or mark in "-–—*·":
        return "-"
    number = NUMBER.match(mark)
    return f"{number.group(1)}." if number else f"- {mark}"


def _join(pages, words):
    """Writes all blocks below each other. A sentence that goes on after a page or column stays one paragraph."""
    result, indents = [], []
    blocks = [block for blocks in pages for block in blocks]
    index = 0
    while index < len(blocks):
        block = blocks[index]
        index += 1
        if block.kind == "code":
            group = [block]
            while index < len(blocks) and blocks[index].kind == "code":
                group.append(blocks[index])
                index += 1
            if sum(len(part.node.lines) for part in group) > 1:
                indents = []
                result.append(("code", _code(group)))
                continue
        if block.kind not in ("text", "code"):
            indents = []
            text = LEADER.sub(" ", block.text)
            if block.kind == "tabs" and result and result[-1][0] == "tabs":
                result[-1] = ("tabs", result[-1][1] + "  \n" + at_start(text))
            else:
                result.append((block.kind, at_start(text) if block.kind == "tabs" else text))
            continue
        lines = block.node.lines
        if block.level is not None:
            indents = []
            result.append(("heading", "#" * (block.level + 1) + " " + escape(LEADER.sub(" ", block.plain))))
            continue
        mark = _list_mark(lines[0])
        text = LEADER.sub(" ", written(lines, words))
        if not mark and re.match(r"\d{1,3}[.)] \S", block.plain):
            mark = f"{re.match(r'\d+', block.plain).group()}."
        if mark:
            # The sign was written as text, maybe in bold. What follows it is the entry.
            sign = written(lines, words, True).split(" ")[0]
            rest = re.sub(r"^(\*{0,3})\\?" + r"\\?".join(re.escape(letter) for letter in sign) + r"(\*{0,3}) ?", lambda found: found.group(1) if not found.group(2) else "", text, count=1)
            while indents and block.left < indents[-1][0] - 3:
                indents.pop()
            if not indents or block.left > indents[-1][0] + 3:
                depth = indents[-1][1] + indents[-1][2] if indents else 0
                indents.append((block.left, depth, len(mark.split(" ")[0]) + 1))
            result.append(("list", " " * indents[-1][1] + mark + " " + rest))
            continue
        kind, before = result[-1] if result else ("", "")
        goes_on = kind in ("text", "list") and before[-1:].isalnum() | (before[-1:] in "-,") and text[:1].islower()
        if goes_on:
            if before.endswith("-") and re.search(r"[^\W\d_]{2,}-$", before):
                result[-1] = (kind, before[:-1] + text)
            else:
                result[-1] = (kind, before + " " + text)
            continue
        if indents and abs(block.left - indents[-1][0]) > 3 and block.left > indents[-1][0]:
            # More text that belongs to the entry above.
            result.append(("list", " " * (indents[-1][1] + indents[-1][2]) + at_start(text)))
            continue
        indents = []
        result.append(("text", at_start(text)))
    text = ""
    for number, (kind, part) in enumerate(result):
        if number:
            text += "\n" if kind == result[number - 1][0] == "list" and re.match(r"\s*(-|\d+\.) ", part) else "\n\n"
        text += part
    return text.strip() + "\n"


def convert(document, target, report):
    pages, looks, words = [], Counter(), vocabulary(document)
    count, empty, scanned = len(document), [], []
    for number in range(count):
        source = document[number]
        page = read_page(source)
        if page.scanned:
            scanned.append(number + 1)
        blocks = []
        _flow(page.flow, words, blocks, looks)
        sideways = [line for line, *_ in page.turned]
        if sum(line.length for line in sideways) > 200:
            blocks += [Block("tabs", written([line], words), plain=line.text) for line in sideways]
        if not blocks:
            empty.append(number + 1)
        pages.append(blocks)
        report(95 * (number + 1) / count)
    if not any(pages):
        return {"problem": "no-text"}
    full = [list(blocks) for blocks in pages]
    _without_running_heads(pages)
    if not any(pages):
        # The lines that repeat are all there is.
        pages = full
    views = [HeadingView(block) for blocks in pages for block in blocks if block.kind == "text"]
    find_headings(looks, views, LEVELS)
    for view in views:
        view.block.level = view.level
    text = _join(pages, words)
    with open(target, "w", encoding="utf-8", newline="\n") as file:
        file.write(text)
    return {"pages": count, "empty": empty, "scanned": scanned}
