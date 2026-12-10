#!/usr/bin/env python3
"""Turns a folder of USFM files (what eBible.org and open.bible hand out) into the small per-book files the app reads.

    python3 tools/build_bible.py --id ibibio --usfm path/to/usfm-folder

It writes bible/<id>/<BOOK>.json, then prints the book list and local book names to paste into bible/index.json
(see the README). A New Testament only text is fine: the app tells readers which books a version does not have.
Only use texts you are allowed to share, and keep the copyright notice in index.json.
"""
import argparse, json, os, re, sys

BOOKS = [
 ("GEN",50),("EXO",40),("LEV",27),("NUM",36),("DEU",34),("JOS",24),("JDG",21),("RUT",4),("1SA",31),("2SA",24),
 ("1KI",22),("2KI",25),("1CH",29),("2CH",36),("EZR",10),("NEH",13),("EST",10),("JOB",42),("PSA",150),("PRO",31),
 ("ECC",12),("SNG",8),("ISA",66),("JER",52),("LAM",5),("EZK",48),("DAN",12),("HOS",14),("JOL",3),("AMO",9),
 ("OBA",1),("JON",4),("MIC",7),("NAM",3),("HAB",3),("ZEP",3),("HAG",2),("ZEC",14),("MAL",4),
 ("MAT",28),("MRK",16),("LUK",24),("JHN",21),("ACT",28),("ROM",16),("1CO",16),("2CO",13),("GAL",6),("EPH",6),
 ("PHP",4),("COL",4),("1TH",5),("2TH",3),("1TI",6),("2TI",4),("TIT",3),("PHM",1),("HEB",13),("JAS",5),
 ("1PE",5),("2PE",3),("1JN",5),("2JN",1),("3JN",1),("JUD",1),("REV",22)]
CODES = dict(BOOKS)
DROP = {"id","ide","h","toc1","toc2","toc3","mt","mt1","mt2","mt3","s","s1","s2","s3","ms","ms1","mr","r","sr","rem","cl","cp","sp","d","b","periph","rq","lit"}

def clean(t):
    return re.sub(r"\s+", " ", t.replace("\u00b6", " ")).strip()

def parse_book(raw):
    name = ""
    m = re.search(r"^\\h\s+(.+)$", raw, re.M)
    if m: name = clean(m.group(1))
    raw = re.sub(r"\\(f|fe|x|fig)\b.*?\\\1\*", " ", raw, flags=re.S)           # footnotes, cross references, pictures
    raw = re.sub(r"\\w\s+([^|\\]*?)(\|[^\\]*)?\\w\*", r"\1", raw)                 # \w word|attributes\w*
    keep = []
    for line in raw.split("\n"):
        mk = re.match(r"\\([a-z0-9]+)\*?(?:\s|$)", line.strip())
        if mk and mk.group(1) in DROP: continue
        keep.append(line)
    text = " ".join(keep)
    text = re.sub(r"\\(?!c\s|v\s)[a-z0-9+]+\*?", " ", text)                    # every other marker
    chapters, chap, verse = {}, 0, 0
    for tok in re.split(r"(\\c\s+\d+|\\v\s+\d+\w?(?:[-,]\d+\w?)?)", text):
        if tok.startswith("\\c"): chap, verse = int(re.search(r"\d+", tok).group(0)), 0
        elif tok.startswith("\\v"): verse = int(re.search(r"\d+", tok).group(0))
        elif chap and verse:
            slot = chapters.setdefault(chap, {}); slot[verse] = clean(slot.get(verse, "") + " " + tok)
    return name, chapters

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--id", required=True, help="short folder name, e.g. ibibio")
    ap.add_argument("--usfm", required=True, help="folder with the .usfm / .sfm files")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bible"))
    a = ap.parse_args()
    folder = os.path.join(a.out, a.id); os.makedirs(folder, exist_ok=True)
    names, books, total, notes = {}, [], 0, []
    for root, _, files in os.walk(a.usfm):
        for f in sorted(files):
            if not re.search(r"\.(usfm|sfm)$", f, re.I): continue
            raw = open(os.path.join(root, f), encoding="utf-8-sig", errors="replace").read()
            m = re.search(r"\\id\s+([A-Z0-9]{3})", raw)
            if not m or m.group(1) not in CODES: continue
            code = m.group(1); name, chs = parse_book(raw); want = CODES[code]
            arr = []
            for c in range(1, want + 1):
                vs = chs.get(c, {}); last = max([v for v, t in vs.items() if t] or [0])
                if not last: notes.append("%s %d has no text" % (code, c))
                arr.append([vs.get(v, "") for v in range(1, last + 1)])
            total += sum(1 for ch in arr for t in ch if t)
            json.dump({"b": code, "n": name, "c": arr}, open(os.path.join(folder, code + ".json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
            names[code] = name; books.append(code)
    order = [b for b, _ in BOOKS if b in books]
    print("%s: %d verses in %d books" % (a.id, total, len(order)))
    for n in notes[:30]: print("  note:", n)
    print('\nAdd to bible/index.json:\n"books": %s,\n"names": %s' % (json.dumps(order if len(order) < 66 else None), json.dumps({c: names[c] for c in order}, ensure_ascii=False)))

if __name__ == "__main__": main()
