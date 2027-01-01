"""front.py JSON...: the title pages of made/front.py against their truth.json: the title, each author and place once and
in order, the marks of each author, the abstract, the keywords and the notes of authors."""

import json, re, sys, collections, os, unicodedata

K = collections.defaultdict(list)
C = collections.Counter()
nz = lambda s: re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", s).lower())


def rep(k, n, w=""):
    K[k].append((n, w))


for o in (o for f in sys.argv[1:] for o in json.load(open(f))):
    d = o["d"].rstrip("/")
    t = json.load(open(d + "/truth.json"))
    n = os.path.basename(d) + " " + t["style"]
    C["docs"] += 1
    if o.get("err"):
        rep("fault", n, o["err"])
        continue
    B = o["blocks"]
    i = next((i for i, b in enumerate(B) if b["role"][0] == "H" and "introduction" in b["t"].lower()), None)
    if i is None:
        rep("no introduction", n)
        continue
    notes = [b for b in B if b["role"] == "Note"]
    F = [b for b in B[:i] if b["role"] != "Note"]
    behind = [b for b in B[i + 1 :] if b["role"] != "Note"]
    word = lambda s: s.split()[-1]
    h1 = [b for b in F if b["role"] == "H1"]
    if len(h1) != 1 or nz(h1[0]["t"]) != nz(t["title"]):
        rep("title", n, str([b["t"] for b in h1])[:120])
    un = lambda s: re.findall(r"\b(?:[bcdfghklmnprstvwz][aeiou]){3}n\b", s.lower())
    allt = " ".join(b["t"] for b in B)
    cnt = collections.Counter(un(re.sub(r"(?<=[a-z])- (?=[a-z])", "", allt)))
    want = (
        un(t["title"])
        + [w for a in t["authors"] for w in un(a["n"])]
        + [w for p in t["places"] for w in un(p)]
        + un(t["abstract"])
        + [w for k in t["keywords"] for w in un(k)]
        + [w for a in t["authors"] if a["note"] for w in un(a["note"])]
    )
    for w in want:
        C["words"] += 1
        where = [b["role"] + ("" if b in F else "*") for b in B if w in un(b["t"])]
        if not cnt[w] and w not in nz(allt):
            rep("lost", n, w)
        lim = 1
        if w in [x for p in t["places"] for x in un(p)] and t["style"] in (
            "article",
            "scrartcl",
            "ieeeconf",
            "revtex",
            "amsart",
            "acmart",
            "thanksall",
            "ieeejour",
            "quantum",
        ):
            lim = sum(1 for a in t["authors"] for p in a["p"] if w in un(t["places"][p]))
        if any(a["m"] and w in un(a["m"].split("@")[0]) for a in t["authors"]):
            lim += 1
        if cnt[w] > lim:
            if not (t["style"] in ("elsnum", "elsplain") and any(w in un(a["n"]) for a in t["authors"])):
                rep("told more than once", n, f"{w} {cnt[w]} of {lim} in {where}")
        if any(x[0] == "H" for x in where) and w not in un(t["title"]):
            rep("a word of the front in a heading", n, f"{w} {where}")
    # what stands behind the introduction
    for b in behind:
        x = [w for w in un(b["t"]) if w in want]
        if x:
            rep("told behind the introduction", n, b["role"] + " " + b["t"][:90])
            break
    # order of authors and their marks
    if t["style"] == "ieeeand":
        # \\IEEEauthorrefmark{1} is a star, {2} a dagger
        for b in F:
            b["t"] = re.sub("[∗*†‡§¶]", lambda m: f" {max(1, '*∗†‡§¶'.index(m[0]))} ", b["t"])
    line = " ".join(b["t"] for b in F)
    pos = []
    for a in t["authors"]:
        m = re.search(re.escape(a["n"]), line, re.I)
        pos.append(m.start() if m else -1)
    if -1 in pos:
        rep("author not told whole in the front", n, str([a["n"] for a, p in zip(t["authors"], pos) if p < 0])[:100] + " … " + line[:160])
    elif pos != sorted(pos):
        rep("authors in another order", n, line[:200])
    elif t["style"] in ("inst", "authblk", "elsnum", "elsplain", "llncs", "handmarks", "handtab", "revtexsup", "ieeeand", "mnras"):
        P = t["places"]
        one = len(P) == 1
        for k, a in enumerate(t["authors"]):
            C["authors with marks"] += 1
            s = pos[k] + len(a["n"])
            e = pos[k + 1] if k + 1 < len(pos) else None
            block = next(b for b in F if a["n"].lower() in b["t"].lower())
            seg = line[s:e] if e else block["t"][block["t"].lower().index(a["n"].lower()) + len(a["n"]) :]
            seg = re.sub(r"\band\b", "", seg)
            seg = re.split(r"School|Department|University|Institute|\w+ Laboratory", seg)[0]
            marks = re.findall(r"\d+|(?<![a-z])[a-g](?![a-z])", seg)
            alts = [(re.findall(r"\d+|(?<![a-z])[a-g](?![a-z])", al)) for tx, al in block["alts"] if al.startswith("mark")]
            exp = [str(p + 1) for p in a["p"]]
            exl = ["abcdefg"[p] for p in a["p"]]
            if marks not in (exp, exl) and not (one and not marks):
                rep("marks of an author", n, f'{a["n"]}: {marks} for {exp}; "{seg[:40]}"')
        # each place begins with its mark
        for q, p in enumerate(P):
            C["places"] += 1
            b = next((b for b in F if nz(p) in nz(b["t"])), None)
            if not b:
                rep(
                    "place not told whole in one paragraph",
                    n,
                    p + " … " + str([x["t"][:80] for x in F if any(w in un(x["t"]) for w in un(p))]),
                )
                continue
            lead = re.match(r"^\W*(\d+|[a-g])\b", b["t"])
            if not one and (not lead or lead[1] not in (str(q + 1), "abcdefg"[q])):
                rep("place without its mark, or not in a paragraph of its own", n, b["t"][:110])
            if sum(1 for z in P if nz(z) in nz(b["t"])) > 1:
                rep("several places in one paragraph", n, b["t"][:140])
    elif t["style"] in ("article", "scrartcl", "ieeeconf", "amsart", "acmart", "revtex"):
        for k, a in enumerate(t["authors"]):
            C["authors with places below"] += 1
            e = pos[k + 1] if k + 1 < len(pos) else len(line)
            seg = line[pos[k] : e]
            if t["style"] not in ("amsart",) and not all(nz(t["places"][p]) in nz(seg) for p in a["p"]):
                same = [z for z in t["authors"] if z["p"] == a["p"]]
                if not (t["style"] == "revtex" and all(nz(t["places"][p]) in nz(line[pos[k] :]) for p in a["p"])):
                    rep("place not behind its author", n, f'{a["n"]}: {[t["places"][p] for p in a["p"]]} not in "{seg[:120]}"')
            if a["m"] and nz(a["m"]) not in nz(allt):
                rep("address lost", n, a["m"])
    # abstract and keywords
    ab = un(t["abstract"])
    bl = [b for b in F if any(w in un(b["t"]) for w in ab)]
    if any(b["role"] != "P" for b in bl) or len(bl) != 1:
        rep("abstract in parts", n, str([(b["role"], b["t"][:50]) for b in bl]))
    lab = [b for b in F if b["role"][0] == "H" and "abstract" in b["t"].lower()] or [b for b in bl if b["t"].lower().startswith("abstract")]
    if not lab and not t["style"].startswith("revtex") and t["style"] not in ("scrartcl", "acmart"):
        rep("abstract without its name", n, bl[0]["t"][:60] if bl else "")
    if t["keywords"]:
        kb = [b for b in F if any(w in un(b["t"]) for k in t["keywords"] for w in un(k))]
        if len(kb) != 1:
            rep(
                "keywords in parts or not in the front",
                n,
                str([b["t"][:60] for b in kb])
                + " notes "
                + str([b["t"][:60] for b in notes if any(w in un(b["t"]) for k in t["keywords"] for w in un(k))]),
            )
        elif not re.match(r"(key ?words|index terms|additional key)", kb[0]["t"].lower()):
            j = F.index(kb[0])
            if not (j and re.match(r"(\W*key ?words|index terms|additional key)", F[j - 1]["t"].lower())):
                rep("keywords without their name", n, kb[0]["t"][:70])
        elif any(w in un(kb[0]["t"]) for w in ab):
            rep("keywords in the abstract", n, kb[0]["t"][:70])
    # notes of authors: a note, called beside its author
    for a in t["authors"]:
        if not a["note"]:
            continue
        C["notes"] += 1
        w = un(a["note"])
        nn = [b for b in notes if w[0] in un(b["t"])]
        if not nn:
            x = [b for b in B if w[0] in un(b["t"])]
            rep("note of an author is no note", n, str([(b["role"], b["t"][:70]) for b in x]))
            continue
        host = [b for b in B for q in b["refs"] if any(w[0] in un(z) for z in q["notes"])]
        if not host:
            rep("note not called", n, nn[0]["t"][:80])
        elif not any(a["n"].lower() in b["t"].lower() for b in host):
            rep("note called at another", n, str([b["t"][:60] for b in host]))
print(dict(C))
M = int(os.environ.get("M", "5"))
for k, l in sorted(K.items(), key=lambda x: -len({a for a, _ in x[1]})):
    print(f"\n## {k}: {len(l)} in {len({a for a,_ in l})} docs")
    seen = collections.Counter()
    for a, b in l:
        seen[a] += 1
        if seen[a] < 3 and len(seen) <= M:
            print("  ", a, "|", b[:230])
