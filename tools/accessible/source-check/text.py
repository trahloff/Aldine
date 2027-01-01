"""text.py JSON...: captions, footnotes and lists of the source against what is told. Needs pdftotext."""

import sys, os, json, collections

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from source import *

kinds = collections.defaultdict(list)
count = collections.Counter()


def rep(k, n, w):
    kinds[k].append((n, w))


def assemble(d, root, seen=()):
    p = None
    for c in (root, root + ".tex"):
        if os.path.isfile(os.path.join(d, c)):
            p = c
            break
    if not p or p in seen:
        return ""
    t = load(os.path.join(d, p))

    def sub(m):
        n = (m[1] or m[2] or "").strip().strip('"')
        return assemble(d, os.path.normpath(n), seen + (p,)) if n else ""

    return re.sub(r"\\(?:input|include|subfile)\s*(?:\{([^{}]*)\}|([^\s{}\\]+))", sub, t)


def frags(raw, M):
    t = plain(
        DRAW.sub(
            "\\\\includegraphics{x}",
            expand(
                re.sub(
                    r"\$[^$]*\$|\\\(.*?\\\)|\\\[.*?\\\]|\\begin\s*\{(equation|align|tabular|gather|multline|eqnarray)\*?\}.*?\\end\s*\{\1\*?\}",
                    "\\\\ref{x}",
                    raw,
                    flags=re.S,
                ),
                M,
            ),
        )
    )
    return [f for f in (norm(x) for x in re.split("[\2]", t)) if f]


def holds(fr, s):
    """share of the fragments that stand in s one after the other"""
    at = 0
    ok = n = 0
    for f in fr:
        # an unknown command inside: by parts of 12
        for i in range(0, max(1, len(f) - 5), 12):
            g = f[i : i + 12]
            if len(g) < 5 and len(fr) > 1:
                continue
            n += 1
            k = s.find(g, at)
            if k >= 0:
                ok += 1
                at = k + len(g)
    return ok / n if n else None


def body(t):
    m = re.search(r"\\begin\s*\{document\}", t)
    return (t[: m.start()], t[m.end() :]) if m else ("", t)


def main(files):
    for f in files:
        for o in json.load(open(f)):
            if o.get("err"):
                continue
            n = o["d"].rstrip("/.").split("/")[-1]
            tex = [p for p in glob.glob(o["d"] + "/**/*", recursive=True) if re.search(r"\.(tex|sty|cls)$", p)]
            texts = []
            for p in tex:
                try:
                    texts.append(load(p))
                except Exception:
                    pass
            whole = live(assemble(o["d"], o["root"]))
            M = macros(texts + [whole])
            front, t = body(whole)
            import subprocess

            pd = o["d"] + ("/main.out.pdf" if os.path.exists(o["d"] + "/main.out.pdf") else "/main.pdf")
            page = norm(subprocess.run(["pdftotext", pd, "-"], capture_output=True, text=True).stdout.replace("-\n", ""))
            flat = norm(o["flat"])
            count["documents"] += 1
            # what stands in a definition is no text yet
            t = re.sub(r"\\(?:re)?newcommand\s*\*?\s*\{?\\[A-Za-z@]+\}?(?:\[\d\])?(?:\[[^\]]*\])?\s*(?=\{)", lambda m: "\\gobble", t)
            # captions
            caps = [(norm(c["t"]), c) for c in o["caps"]]
            used = collections.Counter()
            for m in re.finditer(
                r"\\(caption|captionof|subcaption|subfloat|subfigure|captionbox|tablecaption|topcaption|bottomcaption|figcaption|tabcaption|plotonecaption)(?![A-Za-z@])",
                t,
            ):
                w = m[1]
                a, e = args(t, m.end(), {"captionof": "smom", "subfloat": "o", "subfigure": "o"}.get(w, "som"))
                raw = a[0] if w.startswith("subf") else a[-1]
                if not raw or raw.startswith("\\") and w.startswith("subfig"):
                    continue
                fr = frags(raw, M)
                if sum(map(len, fr)) < 8:
                    continue
                count["captions"] += 1
                score = [holds(fr, c) or 0 for c, _ in caps]
                top = max(score or [0])
                hit = [i for i, v in enumerate(score) if v >= 0.8 and v == top]
                if not hit:
                    rep(
                        (
                            "caption told as text"
                            if (holds(fr, flat) or 0) >= 0.8
                            else "caption not told" if (holds(fr, page) or 0) >= 0.6 else "z not on the page"
                        ),
                        n,
                        raw.strip().replace("\n", " ")[:110],
                    )
                elif len(hit) > 1 and len({caps[i][0] for i in hit}) == 1 and t.count(raw) < 2:
                    rep("caption told twice", n, caps[hit[0]][1]["t"][:110])
                else:
                    long = len(caps[hit[0]][0])
                    own = sum(map(len, fr))
                    if long > 1.6 * own + 80:
                        rep("caption with more than its words", n, caps[hit[0]][1]["t"][:60] + " … " + caps[hit[0]][1]["t"][-90:])
                for i in hit:
                    used[i] += 1
            # notes
            notes = [norm(x["t"]) for x in o["notes"]]
            refs = [(norm(r["b"]), norm(r["n"])) for r in o["refs"]]
            for m in re.finditer(
                r"\\(footnote|footnotetext|thanks|tablefootnote|blfootnote)(?![A-Za-z@])",
                t if "\\maketitle" not in t else front + "\n\n" + t,
            ):
                src = t if "\\maketitle" not in t else front + "\n\n" + t
                a, e = args(src, m.end(), "om")
                fr = frags(a[1], M)
                if sum(map(len, fr)) < 6:
                    continue
                count["notes"] += 1
                score = [holds(fr, x) or 0 for x in notes]
                top = max(score or [0])
                hit = [i for i, v in enumerate(score) if v >= 0.8 and v == top]
                if not hit:
                    rep(
                        (
                            "note told as text"
                            if (holds(fr, flat) or 0) >= 0.8
                            else "note not told" if (holds(fr, page) or 0) >= 0.6 else "z not on the page"
                        )
                        + (", of \\thanks" if m[1] == "thanks" else ""),
                        n,
                        a[1].strip().replace("\n", " ")[:110],
                    )
                    continue
                if len(hit) > 1 and len({notes[i] for i in hit}) < len(hit) and src.count(a[1]) < 2:
                    rep("note told twice", n, a[1][:80])
                if m[1] == "footnote":
                    before = norm(plain(expand(src[max(0, m.start() - 160) : m.start()], M)))[-14:]
                    r = [b for b, x in refs if x and (notes[hit[0]].startswith(x[:40]) or x.startswith(notes[hit[0]][:40]))]
                    if not r:
                        rep("note without a call", n, a[1].strip()[:90])
                    elif (
                        len(before) >= 8
                        and "\2" not in plain(src[max(0, m.start() - 60) : m.start()])
                        and "$" not in src[max(0, m.start() - 40) : m.start()]
                        and not any(before[-8:] in b[-24:] or b[-8:] and b[-8:] in before for b in r)
                    ):
                        rep("note called at another place", n, f'source "…{before}", told "…{r[0][-20:]}": {a[1].strip()[:50]}')
            # lists
            told = [(l, [norm(i["t"]) for i in l["items"]]) for l in o["lists"]]
            flatitems = [(li, k, x) for li, (l, it) in enumerate(told) for k, x in enumerate(it)]
            names = ["itemize", "enumerate", "description", "compactitem", "compactenum", "compactdesc"] + re.findall(
                r"\\newlist\s*\{([A-Za-z]+)\}\s*\{(?:itemize|enumerate|description)\}", whole
            )
            for m in re.finditer(r"\\begin\s*\{(" + "|".join(names) + r")\*?\}", t):
                e = m[1]
                d = 1
                end = len(t)
                for x in re.compile(r"\\(begin|end)\s*\{(" + "|".join(names) + r")\*?\}").finditer(t, m.end()):
                    d += 1 if x[1] == "begin" else -1
                    if not d:
                        end = x.start()
                        break
                inner = t[m.end() : end]
                items = []
                i = 0
                dep = 0
                last = None
                for x in re.compile(r"\\(begin|end|item)(?![A-Za-z])").finditer(inner):
                    if x[1] == "begin":
                        dep += 1
                    elif x[1] == "end":
                        dep -= 1
                    elif dep == 0:
                        if last is not None:
                            items.append(inner[last : x.start()])
                        last = x.end()
                if last is not None:
                    items.append(inner[last:])
                if not items:
                    continue
                count["lists"] += 1
                count["items"] += len(items)
                where = []
                for it in items:
                    a, e2 = args(it, 0, "o")
                    fr = frags(re.split(r"\\begin\s*\{(?:" + "|".join(names) + ")", it[e2:])[0], M)
                    fr = fr[:1] if fr else fr
                    if not fr or len(fr[0]) < 8 or it[e2:].lstrip()[:1] == "$":
                        where.append(None)
                        continue
                    g = fr[0][:14]
                    c = [(li, k) for li, k, x in flatitems if x[:40].find(g) >= 0]
                    if not c:
                        lab = norm(plain(expand(a[0] or "", M)))
                        rep(
                            "item not told as an item" if g in flat else "item not told" if g in page else "z not on the page",
                            n,
                            (it.strip().replace("\n", " "))[:110],
                        )
                        where.append(None)
                    else:
                        where.append(c)
                w = [x for x in where if x]
                if len(w) > 1:
                    best = max(
                        collections.Counter(li for x in w for li in {a for a, _ in x}).items(),
                        key=lambda x: (x[1], len(told[x[0]][1]) == len(items)),
                    )
                    if best[1] < len(w):
                        rep("items of one list in several", n, f"{best[1]} of {len(w)} in one; " + items[0].strip()[:60])
                    else:
                        ks = [[k for li, k in x if li == best[0]][0] for x in w]
                        if ks != sorted(ks) and len(set(ks)) == len(ks):
                            rep("items in another order", n, items[0].strip()[:60])
                        if len(told[best[0]][1]) != len(items):
                            rep(
                                "other number of items",
                                n,
                                f"{len(items)} in the source, {len(told[best[0]][1])} told; " + items[0].strip().replace(chr(10), " ")[:60],
                            )
    print(dict(count))
    M = int(os.environ.get("M", "5"))
    K = os.environ.get("K")
    for k, l in sorted(kinds.items(), key=lambda x: -len(x[1])):
        if K and K not in k:
            continue
        print(f"\n## {k}: {len(l)} in {len({a for a,_ in l})} documents")
        seen = collections.Counter()
        for a, b in l:
            seen[a] += 1
            if seen[a] > 3 or len(seen) > M:
                continue
            print("  ", a, "|", b)


if __name__ == "__main__":
    main(sys.argv[1:])
