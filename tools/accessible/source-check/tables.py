"""tables.py JSON...: each table of the source against the one that is told; differences by kind.

M=30 names more documents a kind, K=cell only the kinds with this word. MUT=1 plants one fault in
each table that is told and counts how many of them are found; SHOW=1 names those that are not."""

import sys, os, json, collections

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from source import *

kinds = collections.defaultdict(list)
count = collections.Counter()


def sim(a, b):
    if a == b or (len(a) > 5 and sorted(a) == sorted(b)):
        return 1
    if not a or not b:
        return 0
    if len(a) > 2 and len(b) > 2 and (a in b or b in a):
        return 0.5 + 0.5 * min(len(a), len(b)) / max(len(a), len(b))
    return difflib.SequenceMatcher(None, a[:200], b[:200], autojunk=False).ratio()


def close(a, b, wild=False):
    # numbers are the same or not; the mark of a note may stand behind one
    if re.fullmatch(r"\d+", a) and re.fullmatch(r"\d+", b):
        return (
            a == b
            or (len(a) > 5 and sorted(a) == sorted(b))
            # 60.59 ± 0.97 is printed as 60.59(97) by siunitx
            or (len(a) > 4 and a.replace("0", "") == b.replace("0", ""))
            or (len(b) - len(a) in (1, 2) and b.startswith(a))
            or (wild and (b.startswith(a) or a.startswith(b)))
        )
    s = sim(a, b)
    return s >= (0.45 if wild else 0.6)


def grid(rows):
    g = {}
    pos = []
    for r, cs in enumerate(rows):
        c = 0
        p = []
        for x in cs:
            while (r, c) in g:
                c += 1
            for i in range(x["h"]):
                for j in range(x["w"]):
                    g[(r + i, c + j)] = (x, r, c)
            p.append(c)
            c += x["w"]
        pos.append(p)
    return g, pos


def align(S, T):
    n, m = len(S), len(T)
    D = [[0] * (m + 1) for _ in range(n + 1)]
    w = [[0] * m for _ in range(n)]
    for i in range(n):
        for j in range(m):
            a, b = S[i], T[j]
            na = [x for x in a if x]
            nb = [x for x in b if x]
            if not na and not nb:
                w[i][j] = 0.5
                continue
            if not na or not nb:
                continue
            hit = sum(1 for x in na if any(close(x, y) for y in nb))
            w[i][j] = 2 * hit / (len(na) + len(nb)) if len(na) + len(nb) else 0
            w[i][j] = max(w[i][j], 0.9 * sim("".join(na), "".join(nb)))
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            D[i][j] = max(D[i + 1][j], D[i][j + 1], D[i + 1][j + 1] + w[i][j] - 0.25 if w[i][j] > 0.25 else 0)
    i = j = 0
    out = []
    while i < n and j < m:
        if w[i][j] > 0.25 and abs(D[i][j] - (D[i + 1][j + 1] + w[i][j] - 0.25)) < 1e-9:
            out.append((i, j))
            i += 1
            j += 1
        elif D[i][j] == D[i + 1][j]:
            i += 1
        else:
            j += 1
    return out


def rep(kind, name, why):
    kinds[kind].append((name, why))


def compare(name, s, t):
    rows = [r for r in s["rows"] if "cells" in r]
    told = t["rows"]
    count["tables"] += 1
    tn = [[norm(c["t"]) for c in r] for r in told]
    for r in told:
        for c in r:
            c["n"] = norm(c["t"])
    # what stands in a table over pages twice, as its head, is told once
    marks = [r.get("mark") for r in s["rows"]]
    if "endfirsthead" in marks or "endhead" in marks:
        a = []
        stage = []
        for r in s["rows"]:
            m = r.get("mark")
            if m in ("endfirsthead", "endhead", "endfoot", "endlastfoot"):
                if m == "endfirsthead":
                    first = stage
                    a = first
                elif m == "endhead" and not a:
                    a = stage
                stage = []
            elif "cells" in r:
                stage.append(r)
        rows = a + stage
        headrows = len(a)
    else:
        headrows = None
    # a caption typed as a row
    S = [[c["n"] for c in r["cells"]] for r in rows]
    # rows without letters or digits only by their signs
    pairs = align(S, tn)
    ps = dict(pairs)
    pt = {b: a for a, b in pairs}
    for i in range(len(S)):
        if i not in ps and any(S[i]):
            j = "".join(S[i])
            near = [k for k in range(len(tn)) if j and len(j) > 3 and j in "".join(tn[k])]
            rep(
                "row joined to another" if near else "row of the source not told",
                name,
                f"source row {i}: " + " | ".join(c["t"].strip()[:22] for c in rows[i]["cells"])[:150],
            )
    for j in range(len(tn)):
        if j not in pt and any(tn[j]):
            rep("told row not in the source", name, f"told row {j}: " + " | ".join(c["t"][:22] for c in told[j])[:150])
    g, pos = grid(told)
    ncol = max([sum(c["w"] for c in r["cells"]) for r in rows] or [0])
    tcol = max([c for _, c in g] or [-1]) + 1
    shift = tcol != ncol
    if shift:
        rep(
            "other number of columns",
            name,
            (
                f"{ncol} in the source, {tcol} told; first row " + " | ".join(c["t"].strip()[:14] for c in rows[0]["cells"])[:100]
                if rows
                else ""
            ),
        )
    over = 0
    for i, j in pairs:
        row = [c for c in rows[i]["cells"]]
        for c in row:
            count["cells"] += 1
            here = g.get((j, c["c"]))
            if not c["n"]:
                if here and here[0]["n"] and here[1] == j and c["h"] == 1 and not c["wild"] and not shift and here[0]["h"] == 1:
                    rep("words where the source has none", name, f'source row {i} column {c["c"]}: told "{here[0]["t"][:40]}"')
                continue
            if shift:
                if not any(close(c["n"], x["n"], c["wild"]) or (len(c["n"]) > 0 and c["n"] in x["n"]) for x in told[j]) and not any(
                    g.get((j, k)) and close(c["n"], g[(j, k)][0]["n"], c["wild"]) for k in range(tcol)
                ):
                    rep(
                        "cell not told in its row",
                        name,
                        f'source row {i}: "{c["t"].strip()[:40]}", told row {j}: ' + " | ".join(x["t"][:16] for x in told[j])[:110],
                    )
                continue
            if here and (close(c["n"], here[0]["n"], c["wild"]) or (len(c["n"]) < 3 and c["n"] in here[0]["n"])):
                if here[0]["w"] != c["w"] and here[0]["w"] < c["w"]:
                    over += 1
                continue
            # where else
            at = [k for k in range(tcol) if (j, k) in g and close(c["n"], g[(j, k)][0]["n"])]
            up = [r for r in range(len(told)) if (r, c["c"]) in g and g[(r, c["c"])][1] == r and close(c["n"], g[(r, c["c"])][0]["n"])]
            say = f'source row {i} column {c["c"]}: "{c["t"].strip()[:40]}", told there "{here[0]["t"][:30] if here else None}"'
            if at:
                rep("cell under another head", name, say + f", it is in column {at[0]}")
            elif up:
                rep("cell in another row", name, say + f", it is in row {up[0]} (its own is {j})")
            else:
                rep("cell not told in its row", name, say)
    # heads
    if headrows is None:
        headrows = next((k for k, r in enumerate(rows) if k and r["full"]), 0)
    head = 0
    for r in told:
        f = [c for c in r if c["n"] or c["t"]]
        if f and all(c["r"] == "TH" and c["s"] == "Column" for c in f):
            head += 1
        elif not f and head:
            head += 1
        else:
            break
    src = sum(1 for k in range(headrows) if k in ps)
    if head != src:
        rep(
            f'head: {"more" if head>src else "fewer" if head else "none"}',
            name,
            f"{src} above the first line, {head} told; rows "
            + " // ".join(" | ".join(c["t"].strip()[:12] for c in r["cells"])[:60] for r in rows[:3]),
        )
    # names of rows
    body = [(i, j) for i, j in pairs if j >= head]
    odd = []
    names = 0
    for i, j in body:
        c = rows[i]["cells"][0]
        x = g.get((j, 0))
        if x and c["n"] and re.search("[a-z]{2}", c["n"]):
            if x[0]["r"] == "TH":
                names += 1
            else:
                odd.append(i)
    # notes below the last row, and one word in a column of numbers, name nothing
    last = max([i for i, _ in body] or [0])
    wide = lambda i: len([c for c in rows[i]["cells"] if c["n"]]) == 1 and rows[i]["cells"][0]["w"] >= ncol - 1
    while odd and odd[-1] == last and wide(last):
        odd.pop()
        last -= 1
    filled = [rows[i]["cells"][0]["n"] for i, _ in body if rows[i]["cells"][0]["n"]]
    if sum(1 for w in filled if re.search("[a-z]{2}", w)) < len(filled) / 2:
        odd = []
    if odd:
        rep(
            "name of a row is no head" + ("" if names else ", in the whole table"),
            name,
            f"{len(odd)} of {len(odd)+names}, first source row {odd[0]}: "
            + " | ".join(c["t"].strip()[:18] for c in rows[odd[0]]["cells"])[:110],
        )


def mutate(rows, rnd):
    # plants one fault in a told table; its kind
    body = [r for r in rows if len([c for c in r if norm(c["t"])]) > 2]
    if len(body) < 3:
        return None
    k = rnd.choice(["swap cells", "swap rows", "drop cell", "join rows", "drop row", "wrong name row"])
    r = rnd.choice(body[1:])
    i = rows.index(r)
    full = [j for j, c in enumerate(r) if norm(c["t"])]
    if k == "swap cells":
        a, b = rnd.sample(full, 2)
        if norm(r[a]["t"]) == norm(r[b]["t"]):
            return None
        r[a]["t"], r[b]["t"] = r[b]["t"], r[a]["t"]
    elif k == "drop cell":
        r[rnd.choice(full)]["t"] = ""
    elif k == "drop row":
        rows.pop(i)
    else:
        o = rnd.choice([x for x in body[1:] if x is not r]) if len(body) > 2 else None
        if not o or len(o) != len(r):
            return None
        if k == "swap rows":
            j = rnd.choice(full)
            if norm(r[j]["t"]) == norm(o[j]["t"]):
                return None
            r[j]["t"], o[j]["t"] = o[j]["t"], r[j]["t"]
        elif k == "wrong name row":
            if norm(r[0]["t"]) == norm(o[0]["t"]):
                return None
            r[0]["t"], o[0]["t"] = o[0]["t"], r[0]["t"]
        else:
            for a, b in zip(r, o):
                a["t"] += " " + b["t"]
            rows.remove(o)
    return k


def main(files):
    for f in files:
        for o in json.load(open(f)):
            d = o["d"]
            n = "/".join(d.rstrip("/.").split("/")[-1:])
            if o.get("err"):
                print("ERR", n, o["err"])
                continue
            tex = [p for p in glob.glob(d + "/**/*", recursive=True) if re.search(r"\.(tex|sty|cls|ltx|def|tikz|txt|inc)$", p)]
            T = {}
            for p in tex:
                try:
                    T[os.path.normpath(os.path.relpath(p, d))] = load(p)
                except Exception:
                    pass
            M = macros(T.values())
            if o["root"] in T:
                M.update(macros([T[o["root"]]]))
            told = [t for t in o["tabs"] if not t["nested"]]
            used = set()
            byfile = collections.defaultdict(list)
            for t in told:
                if t["ev"]:
                    byfile[os.path.normpath(t["ev"][0])].append(t)
            reach = set(byfile) | {os.path.normpath(c["l"][0]) for c in o["caps"] if c["l"] and isinstance(c["l"][0], str)} | {o["root"]}
            for p in sorted(reach):
                if p not in T:
                    continue
                body = T[p]
                cut = body.find("\\end{document}")
                body = live(body if cut < 0 else body[:cut])
                # a formula set as an array is told as a table where it is one
                arrays = [
                    body.count("\n", 0, m.start()) + body.count("\1", 0, m.start()) + 1 for m in re.finditer(r"\\begin\s*\{array\}", body)
                ]
                for t in byfile[p]:
                    t["array"] = any(-1 <= t["ev"][1] - a <= 1 for a in arrays)
                own_t = tables(body, M)
                for a, b in zip(own_t, own_t[1:] + [None]):
                    a["next"] = (b["line"] - 1) if b else 10**9
                for s in own_t:
                    count["source"] += 1
                    name = f'{n} {p}:{s["line"]}'
                    c = [t for t in byfile[p] if id(t) not in used and s["line"] - 1 <= t["ev"][1] <= s["next"]]
                    own = [y["n"] for r in s["rows"] if "cells" in r for y in r["cells"] if y["n"]][:80]
                    like = lambda t: sum(1 for y in own if y in {norm(z["t"]) for r in t["rows"] for z in r})
                    c.sort(key=lambda t: (-like(t), abs(t["ev"][1] - s["line"])))
                    # in the argument of a command TeX tells the line where that ends, behind the tables that follow in it
                    if (not c or like(c[0]) < len(own) / 3) and len(own) > 3:
                        more = [
                            t
                            for t in byfile[p]
                            if id(t) not in used and s["line"] <= t["ev"][1] <= s["next"] + 80 and like(t) > len(own) / 2
                        ]
                        if more:
                            c = sorted(more, key=lambda t: -like(t))
                    if not c:
                        rep(
                            "table of the source not told as one",
                            name,
                            s["env"]
                            + " "
                            + " // ".join(" | ".join(x["t"].strip()[:14] for x in r["cells"])[:50] for r in s["rows"][:3] if "cells" in r),
                        )
                        continue
                    used.add(id(c[0]))
                    if len([t for t in c if like(t) > 1]) > 1 and not s["nestedtab"]:
                        rep("told as several tables", name, f"{len(c)}")
                    if os.environ.get("MUT"):
                        import random, copy

                        rnd = random.Random(name + os.environ["MUT"])
                        t = copy.deepcopy(c[0])
                        before = sum(len(v) for v in kinds.values())
                        compare(name, s, copy.deepcopy(c[0]))
                        clean = sum(len(v) for v in kinds.values()) - before
                        k = mutate(t["rows"], rnd)
                        if not k:
                            continue
                        before += clean
                        compare(name, s, t)
                        new = sum(len(v) for v in kinds.values()) - before
                        count["planted " + k] += 1
                        count["found " + k] += new > clean
                        if new <= clean and os.environ.get("SHOW"):
                            print("MISSED", k, name)
                        continue
                    try:
                        compare(name, s, c[0])
                    except Exception as e:
                        rep("fault of this check", name, repr(e)[:120])
            for t in told:
                if id(t) not in used and not t.get("array"):
                    rep("told table without a source", f'{n} {t["ev"]}', " | ".join(c["t"][:14] for c in (t["rows"] or [[]])[0])[:90])
    print(dict(count))
    M = int(os.environ.get("M", "4"))
    K = os.environ.get("K")
    for k, l in sorted(kinds.items(), key=lambda x: -len({a for a, _ in x[1]})):
        if K and K not in k:
            continue
        print(f"\n## {k}: {len(l)} in {len({a for a,_ in l})} tables, {len({a.split()[0] for a,_ in l})} documents")
        seen = collections.Counter()
        for a, b in l:
            seen[a] += 1
            if seen[a] > (2 if not K else 6) or len(seen) > M:
                continue
            print("  ", a, "|", b)


if __name__ == "__main__":
    main(sys.argv[1:])
