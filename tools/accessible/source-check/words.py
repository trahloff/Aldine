"""words.py JSON...: whether each made-up word of the documents of made/text.py and made/short.py is told once, and in the
order of the source."""

import sys, os, json, re, collections

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from source import args

WORD = re.compile(r"\b(?:[bcdfghklmnprstvwz][aeiou]){3}n\b")


def main_text(t):
    """the text without what stands elsewhere on the page: notes and floats"""
    out, i = "", 0
    for m in re.finditer(r"\\footnote(?=\{)|\\begin\{(figure|table|center)\}", t):
        if m.start() < i:
            continue
        out += t[i : m.start()]
        i = t.index("\\end{%s}" % m[1], m.end()) if m[1] else args(t, m.end(), "m")[1]
    return out + t[i:]


total = collections.Counter()
for file in sys.argv[1:]:
    for o in json.load(open(file)):
        name = os.path.basename(o["d"].rstrip("/"))
        if o.get("err"):
            print("ERR", name, o["err"])
            continue
        t = open(os.path.join(o["d"], o["root"])).read()
        t = t[max(t.find("\\maketitle"), t.find("\\begin{document}")) :]
        # a word parted at the end of a line is one again
        flat = re.sub(r"(?<=[a-z])- (?=[a-z])", "", o["flat"])
        told = collections.Counter(WORD.findall(flat))
        close = re.sub(r"[ -]", "", flat)
        words = WORD.findall(t)
        lost = [w for w in words if not told[w] and w not in close]
        twice = [w for w in words if told[w] > 1]
        own = [w for w in WORD.findall(main_text(t)) if told[w] == 1]
        moved = own != [w for w in WORD.findall(flat) if w in set(own)]
        total.update(documents=1, words=len(words), lost=len(lost), twice=len(twice), **{"in another order": int(moved)})
        if lost or twice or moved:
            print(name, "lost", lost[:5], "twice", twice[:5], "in another order" if moved else "")
print(dict(total))
