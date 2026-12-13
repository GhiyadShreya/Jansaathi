"""
Builds the scheme search index (backend/data/schemes.db) that the RAG chat and the matcher read.

    python -m scripts.ingest_schemes                 # download the sources, then build
    python -m scripts.ingest_schemes --csv a.csv --extra b.csv   # build from local files

Sources (both are third-party copies of myScheme, https://www.myscheme.gov.in, the Government
of India's scheme portal; NOT an official feed, so every scheme except our hand-checked ones is
marked unverified and the app asks people to confirm on the official site):
  - pramanikkunal65/GovtScheme_AI (MIT): ~4,600 central and state schemes with state, ministry,
    details, benefits and eligibility.
  - Shree0804/Multilingual_Government_Schemes_Dataset: adds the myScheme page slug (for a link),
    the documents needed and how to apply, for ~1,200 of them.
The 21 schemes in app/services/scheme_reference.py are added as verified and keep their checked facts.
When official access through API Setu is granted, add it as another source in load_rows().
"""
from __future__ import annotations

import argparse
import ast
import csv
import hashlib
import io
import json
import re
import sqlite3
import sys
import time
from pathlib import Path

import httpx

from app.services.scheme_reference import MYSCHEME_URL, SCHEMES
from app.services.scheme_tags import SchemeTags, extract_tags

MAIN_URL = "https://huggingface.co/datasets/pramanikkunal65/GovtScheme_AI/resolve/main/myscheme_cleaned.csv"
EXTRA_URL = ("https://huggingface.co/datasets/Shree0804/Multilingual_Government_Schemes_Dataset"
             "/resolve/main/finalized_data.csv")
SOURCE_NOTE = "Copy of myScheme (myscheme.gov.in) via Hugging Face datasets; not an official feed"
DB_PATH = Path(__file__).resolve().parents[1] / "data" / "schemes.db"

csv.field_size_limit(10**9)


def _download(url: str) -> str:
    print(f"Downloading {url} ...")
    with httpx.Client(timeout=120, follow_redirects=True) as c:
        r = c.get(url)
        r.raise_for_status()
        return r.content.decode("utf-8")


def _read_csv(text: str) -> list[dict]:
    return list(csv.DictReader(io.StringIO(text)))


def _list(value: str) -> list[str]:
    """"['Gujarat']" or "Agriculture, Health" -> a clean list."""
    value = (value or "").strip()
    if value.startswith("["):
        try:
            items = ast.literal_eval(value)
            out = []
            for item in items:
                out += [p.strip() for p in str(item).split(",")]
            return [p for p in out if p]
        except (ValueError, SyntaxError):
            pass
    return [p.strip(" '\"[]") for p in value.split(",") if p.strip(" '\"[]")]


def clean(text: str) -> str:
    text = (text or "").replace("﻿", " ")
    text = re.sub(r"^\s*#{1,6}\s*", "", text, flags=re.M)        # markdown headings
    text = re.sub(r"^\s*>\s*", "", text, flags=re.M)             # quotes
    text = re.sub(r"\*\*(.*?)\*\*", r"\1", text)
    text = re.sub(r"^\s*[-*•]\s*$", "", text, flags=re.M)        # empty bullets
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text)
    return text.strip()


def _key(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (name or "").lower())


def _id(name: str, state: str) -> str:
    return hashlib.sha1(f"{name}|{state}".encode()).hexdigest()[:12]


def load_rows(main_csv: str, extra_csv: str | None) -> list[dict]:
    extra = {}
    if extra_csv:
        for r in _read_csv(extra_csv):
            extra.setdefault(_key(r.get("scheme_name", "")), r)

    rows, seen = [], set()
    for r in _read_csv(main_csv):
        name = clean(r.get("Scheme Name", ""))
        if not name:
            continue
        states = _list(r.get("State", "")) or ["All"]
        level = (r.get("Level") or "").strip() or ("Central" if states == ["All"] else "State")
        uid = _id(name, ",".join(states))
        if uid in seen:
            continue
        seen.add(uid)
        x = extra.get(_key(name), {})
        slug = (x.get("slug") or "").strip()
        application = clean(r.get("Application Process", ""))
        if len(application) < 40:
            application = clean(x.get("application", ""))
        rows.append({
            "id": uid, "name": name, "short_title": clean(r.get("Short Title", "")),
            "level": level, "states": states, "ministry": clean(r.get("Nodal Ministry", "")),
            "categories": _list(r.get("Category", "")),
            "details": clean(r.get("Details", "")), "benefits": clean(r.get("Benefits", "")),
            "eligibility": clean(r.get("Eligibility Criteria", "")), "application": application,
            "documents": clean(x.get("documents", "")), "tags_text": clean(x.get("tags", "")),
            "url": f"{MYSCHEME_URL}/schemes/{slug}" if re.fullmatch(r"[a-z0-9-]+", slug) else "",
            "verified": 0, "source": SOURCE_NOTE,
        })
    return rows


def add_verified(rows: list[dict]) -> int:
    """Our hand-checked schemes: replace the copy's text with the checked facts and official site."""
    by_title = {_key(r["short_title"]): r for r in rows if r["level"] == "Central" and r["short_title"]}
    by_name = {_key(r["name"]): r for r in rows if r["level"] == "Central"}
    added = 0
    for name, code, hindi, facts, url in SCHEMES:
        row = by_title.get(_key(code)) or by_name.get(_key(name))
        if row is None:
            row = {"id": _id(name, "All"), "name": name, "short_title": code, "level": "Central",
                   "states": ["All"], "ministry": "", "categories": [], "details": "", "benefits": "",
                   "eligibility": "", "application": "", "documents": "", "tags_text": ""}
            rows.append(row)
            added += 1
        row.update({
            "name": name, "short_title": code, "code": code, "hindi_name": hindi,
            "details": facts + ("\n" + row["details"] if row["details"] else ""),
            "url": url, "verified": 1, "source": "Checked against the official scheme website",
        })
    return added


def build(rows: list[dict], db_path: Path) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = db_path.with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    con = sqlite3.connect(tmp)
    con.executescript("""
        CREATE TABLE schemes (
            id TEXT PRIMARY KEY, name TEXT, short_title TEXT, code TEXT, hindi_name TEXT,
            level TEXT, states TEXT, ministry TEXT, categories TEXT,
            details TEXT, benefits TEXT, eligibility TEXT, application TEXT, documents TEXT,
            url TEXT, verified INTEGER, source TEXT, tags TEXT
        );
        -- One row per scheme section, so a match points at the part that answers the question.
        CREATE VIRTUAL TABLE chunks USING fts5(
            scheme_id UNINDEXED, section UNINDEXED, name, body, tokenize = 'porter unicode61'
        );
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    """)
    for r in rows:
        tags: SchemeTags = extract_tags(r["eligibility"], f"{r['name']}\n{r['tags_text']}\n{r['details'][:400]}")
        con.execute(
            "INSERT INTO schemes VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (r["id"], r["name"], r["short_title"], r.get("code"), r.get("hindi_name"), r["level"],
             json.dumps(r["states"]), r["ministry"], json.dumps(r["categories"]), r["details"], r["benefits"],
             r["eligibility"], r["application"], r["documents"], r["url"], r["verified"], r["source"],
             json.dumps(tags.to_dict())),
        )
        title = " ".join(x for x in (r["name"], r["short_title"], r["tags_text"], " ".join(r["categories"])) if x)
        for section in ("details", "benefits", "eligibility", "application", "documents"):
            if r[section]:
                con.execute("INSERT INTO chunks VALUES (?,?,?,?)", (r["id"], section, title, r[section][:4000]))
    con.execute("INSERT INTO meta VALUES ('built_at', ?)", (time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),))
    con.execute("INSERT INTO meta VALUES ('source', ?)", (SOURCE_NOTE,))
    con.execute("INSERT INTO meta VALUES ('count', ?)", (str(len(rows)),))
    con.commit()
    con.execute("INSERT INTO chunks(chunks) VALUES ('optimize')")
    con.commit()
    con.close()
    tmp.replace(db_path)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", help="local copy of the main CSV instead of downloading it")
    ap.add_argument("--extra", help="local copy of the extra CSV (slugs, documents)")
    ap.add_argument("--db", default=str(DB_PATH))
    args = ap.parse_args(argv)
    main_csv = Path(args.csv).read_text(encoding="utf-8") if args.csv else _download(MAIN_URL)
    try:
        extra_csv = Path(args.extra).read_text(encoding="utf-8") if args.extra else _download(EXTRA_URL)
    except Exception as e:  # the extra data is optional
        print(f"Extra data not loaded ({e}); continuing without links and document lists.")
        extra_csv = None
    rows = load_rows(main_csv, extra_csv)
    added = add_verified(rows)
    build(rows, Path(args.db))
    linked = sum(1 for r in rows if r["url"])
    print(f"Built {args.db}: {len(rows)} schemes ({sum(r['verified'] for r in rows)} verified, "
          f"{added} added that the copy lacked), {linked} with a link.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
