"""Keeps the memory low while a long Word or PowerPoint file is put together."""

import zipfile

from lxml import etree


def finish(part, data=None):
    """Keeps a part of the file as plain bytes. As a tree of objects it needs about ten times as much memory."""
    kept = part.blob if data is None else data
    part.__class__ = type("FinishedPart", (type(part),), {"blob": kept})
    part._element = None
    part.__dict__.pop("slide", None)


def save(book, target, expected):
    """Saves a Word or PowerPoint file, of about the expected number of bytes.

    Files live in the memory of the browser. A file that grows is copied again and again, and the
    old copies stay around for a while. So the room is reserved once, and the rest given back.
    """
    with open(target, "wb") as file:
        file.truncate(expected)
    with open(target, "r+b") as file:
        book.save(file)
        # The list of parts is written last, so this is the end.
        file.truncate()


def count_in(target, start, *tags):
    """Counts the first of these tags in the finished file, and fails when a part cannot be read. The others are only let go of."""
    found = 0
    with zipfile.ZipFile(target) as file:
        if file.testzip():
            return 0
        for name in file.namelist():
            if name.startswith(start) and name.endswith(".xml"):
                with file.open(name) as part:
                    for _, element in etree.iterparse(part, tag=tags):
                        found += element.tag == tags[0]
                        if element.tag != tags[0]:
                            element.clear()
                            while element.getprevious() is not None:
                                del element.getparent()[0]
    return found
