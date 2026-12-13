"""Measure an official Jan Suraksha consent form and write where each answer goes.

    pip install pypdfium2
    python build_layout.py public/forms/PMJJBY-en.pdf public/forms/PMJJBY-en.layout.json

The forms are flat PDFs (no fillable fields). The applicant's details table on page 2 has
the same rows in every form (PMSBY adds a disability row), so cells are found from the table's ruled lines and named by
position. Text positions (date, KYC blank, premium blank) are found by searching the page text.
"""
import json
import sys

import pypdfium2 as pdfium
import pypdfium2.raw as raw

ROWS = [
    ("name", "father_husband"),
    ("address", "city"),
    ("district", "state"),
    ("pin", "mobile"),
    ("account_no", "ifsc"),
    ("kyc_doc", "kyc_id"),
    ("pan", "aadhaar"),
    ("dob", "email"),
    ("nominee", ("nominee_dob", "nominee_relation")),
    ("guardian", "guardian_relation"),
    ("nominee_mobile", "guardian_mobile"),
    ("nominee_email", "guardian_email"),
]
PAD = 2.0


def lines(page):
    hs, vs = [], []
    for obj in page.get_objects(max_depth=5):
        if obj.type != raw.FPDF_PAGEOBJ_PATH:
            continue
        left, bottom, right, top = obj.get_pos()
        if right - left > 20 and top - bottom < 3:
            hs.append(((top + bottom) / 2, left, right))
        elif top - bottom > 8 and right - left < 3:
            vs.append(((left + right) / 2, bottom, top))
    return hs, vs


def cluster(values, tol=2.5):
    out = []
    for v in sorted(values):
        if out and v - out[-1][-1] <= tol:
            out[-1].append(v)
        else:
            out.append([v])
    return [sum(c) / len(c) for c in out]


def find_text(page, needle):
    tp = page.get_textpage()
    match = tp.search(needle, match_case=False).get_next()
    if not match:
        raise SystemExit(f"text not found: {needle!r}")
    start, count = match
    boxes = [tp.get_charbox(i) for i in range(start, start + count)]
    return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)


def main(pdf_path, out_path):
    pdf = pdfium.PdfDocument(pdf_path)
    page = pdf[1]
    rows = list(ROWS)
    if page.get_textpage().search("Whether suffering", match_case=False).get_next():
        rows.insert(8, ("disability", "disability_details"))
    hs, vs = lines(page)
    cols = cluster([x for x, _, _ in vs])
    if len(cols) != 5:
        raise SystemExit(f"expected 5 column lines, found {len(cols)}: {cols}")
    left_rows = sorted(cluster([y for y, x0, x1 in hs if x0 < cols[1] - 5]), reverse=True)
    right_rows = sorted(cluster([y for y, x0, x1 in hs if x0 >= cols[2] - 5]), reverse=True)
    if len(left_rows) != len(rows) + 1:
        raise SystemExit(f"expected {len(rows) + 1} row lines, found {len(left_rows)}")

    def cell(x0, x1, top, bottom):
        return {"page": 1, "x": x0 + PAD, "y": bottom + PAD, "w": x1 - x0 - 2 * PAD, "h": top - bottom - 2 * PAD}

    cells = {}
    for i, (left, right) in enumerate(rows):
        top, bottom = left_rows[i], left_rows[i + 1]
        cells[left] = cell(cols[1], cols[2], top, bottom)
        if isinstance(right, tuple):
            split = next(y for y in right_rows if bottom < y < top)
            cells[right[0]] = cell(cols[3], cols[4], top, split)
            cells[right[1]] = cell(cols[3], cols[4], split, bottom)
        else:
            cells[right] = cell(cols[3], cols[4], top, bottom)

    x0, y0, x1, _ = find_text(page, "Date:")
    cells["date"] = {"page": 1, "x": x1 + 4, "y": y0, "w": 60, "h": 10}
    x0, y0, _, y1 = find_text(page, "as proof of my identity")
    lead = find_text(page, "copy of my")
    # Written just above the dashed blank, so the dashes don't run through the text.
    cells["kyc_doc_line"] = {"page": 1, "x": lead[2] + 3, "y": y0 + 4, "w": x0 - lead[2] - 6, "h": y1 - y0}

    first = pdf[0]
    try:
        _, py0, px1, py1 = find_text(first, "with Rs.")
        bx0 = find_text(first, "(applicable premium")[0]
        cells["premium"] = {"page": 0, "x": px1 + 3, "y": py0, "w": bx0 - px1 - 6, "h": py1 - py0}
    except SystemExit:
        pass  # PMSBY prints its premium; there is no blank

    w, h = page.get_size()
    with open(out_path, "w") as f:
        json.dump({"source": pdf_path.rsplit("/", 1)[-1], "page_size": [w, h], "cells": cells}, f, indent=1)
    print(f"{out_path}: {len(cells)} positions")


if __name__ == "__main__":
    main(*sys.argv[1:3])
