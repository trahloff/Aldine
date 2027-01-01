"""formulas.py JSON...: each formula of the source against its MathML: every sign once, in order and in the same part.

K=letters only the kinds with this word, M=20 more examples. MUT=1 plants faults in the MathML and in the words and counts
how many are found."""

import sys, os, json, glob, re, collections, bisect, difflib, random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from formulasource import *

C = collections.Counter()
K = collections.defaultdict(list)
U = collections.Counter()
ENV = "equation align gather multline eqnarray displaymath math flalign alignat dmath".split()
OPEN = re.compile(r"\\begin\s*\{((?:" + "|".join(ENV) + r")\*?)\}|\\\[|\\\(|\$\$|\$")


def clean(t):
    out = []
    for l in t.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        m = re.search(r"(?<!\\)(?:\\\\)*%", l)
        out.append(l if not m else l[: m.end() - 1] + " " * (len(l) - m.end() + 1))
    return "\n".join(out)


def segments(t):
    """[(from,to,inner)] of the formulas of a file"""
    S = []
    i = 0
    while True:
        m = OPEN.search(t, i)
        if not m:
            break
        a = m.start()
        if (len(re.search(r"\\*$", t[:a])[0]) % 2) or (
            m[0] != "$" and m[0] != "$$" and a and t[a - 1] == "\\" and len(re.search(r"\\*$", t[:a])[0]) % 2
        ):
            i = a + 1
            continue
        i = m.end()
        if m[1]:
            e = t.find("\\end{" + m[1] + "}", i)
            if e < 0:
                continue
            b = i
            if m[1].startswith("alignat"):
                _, b = args(t, b, "m")
            S.append((a, e + len(m[1]) + 6, t[b:e], m[1]))
            i = e + len(m[1]) + 6
        elif m[0] in ("\\[", "\\("):
            e = t.find("\\]" if m[0] == "\\[" else "\\)", i)
            if e < 0:
                continue
            S.append((a, e + 2, t[i:e], m[0]))
            i = e + 2
        else:
            q = m[0]
            j = i
            d = 0
            while j < len(t):
                if t[j] == "\\":
                    j += 2
                    continue
                if t[j] == "{":
                    d += 1
                elif t[j] == "}":
                    d -= 1
                    if d < 0:
                        break
                elif t.startswith(q, j) and d <= 0:
                    break
                elif q == "$" and t.startswith("\n\n", j) and d <= 0:
                    break
                j += 1
            if j >= len(t) or not t.startswith(q, j):
                continue
            S.append((a, j + len(q), t[i:j], q))
            i = j + len(q)
    return S


def letters(l):
    return [x for x in l if len(x) == 1 and x.isalnum()]


def leaves(l):
    return [x for x in l if x[0] != "<" and x not in (";", ">", "/") or x in "<"]


def even(l, told=False):
    """what is the same though written otherwise"""
    o = []
    for x in l:
        if x == ";":
            continue
        if x in ("°", "∘"):
            x = "∘"
        if x == "." and o[-2:] == [".", "."]:
            o[-2:] = ["…"]
            continue
        if x == "…" and o[-1:] == ["…"]:
            continue
        if x == "<" and o[-1:] == ["<"]:
            o[-1] = "≪"
            continue
        if x == ">s" and o[-1:] == [">s"]:
            o[-1] = "≫"
            continue
        if x == "−" and o[-1:] == ["−"]:
            continue
        if x == "|" and o[-1:] == ["|"]:
            o[-1] = "‖"
            continue
        if x == "<^" and o[-3:] in (["<^", "′", ">"], ["′′", ">"]):
            o.pop()
            continue
        o.append(x)
    # the sign at the end of a formula may be told with the text
    while o and o[-1] in (",", ".", ";", ":"):
        o.pop()
    return o


NUMBER = re.compile(r"(?:^| )\( (?:[A-Za-z0-9*′.−-] ){1,9}\)( ;)?$")
ROWS = re.compile(r" \( (?:[A-Za-z0-9*′.−-] ){1,9}\) ;")


def unnumbered(t, how, inner, s=None):
    """without the number of the equation"""
    if s is not None and even(t) == even(s):
        return t
    if how.rstrip("*") == "$" or (how[-1:] == "*" or how in ("\\[", "$$", "\\(")) and "\\tag" not in inner:
        return t
    x = " ".join(t)
    y = ROWS.sub(" ;", NUMBER.sub("", x))
    return y.split(" ") if y else []


def kind(s, t):
    """how two forms differ"""
    s, t = even(s), even(t)
    if s == t:
        return None
    a, b = [collections.Counter(leaves(x)) for x in (s, t)]
    la, lb = letters(s), letters(t)
    if la != lb:
        lost = collections.Counter(la) - collections.Counter(lb)
        more = collections.Counter(lb) - collections.Counter(la)
        if lost and more:
            return "letters or digits: other ones"
        if lost:
            return "letters or digits lost"
        if more:
            return "letters or digits told that are not there"
        return "letters or digits in another order"
    if a != b:
        lost, more = a - b, b - a
        return (
            "signs: "
            + ("other ones" if lost and more else "lost" if lost else "more")
            + " "
            + " ".join(sorted(lost)[:3])
            + (" for " if more else "")
            + " ".join(sorted(more)[:3])
        )
    if leaves(s) != leaves(t):
        return "signs in another order"
    x = [y for y in s if y[0] == "<" and len(y) > 1]
    y = [z for z in t if z[0] == "<" and len(z) > 1]
    p, q = collections.Counter(x), collections.Counter(y)
    return "nesting: " + (" ".join(sorted((p - q))) + " for " + " ".join(sorted((q - p))) if p != q else "other place")


def show(l):
    return " ".join(l)


def main(files):
    for f in files:
        for o in json.load(open(f)):
            n = os.path.basename(o["d"].rstrip("/."))
            if o.get("err"):
                print("ERR", n, o["err"])
                continue
            d = o["d"]
            T = {}
            TT = []
            for p in glob.glob(d + "/**/*", recursive=True):
                if re.search(r"\.(tex|sty|cls|ltx|def|inc)$", p):
                    try:
                        b = open(p, "rb").read()
                    except OSError:
                        continue
                    try:
                        x = b.decode("utf8")
                    except UnicodeDecodeError:
                        x = b.decode("latin1")
                    T[os.path.normpath(os.path.relpath(p, d))] = (x, clean(x))
                    TT.append(re.sub(r"(?<!\\)%.*\n?\s*", "", x))
            M = {}
            for x in TT:
                M.update(macros([x]))
            for x in TT:
                for m in re.finditer(r"\\DeclareMathOperator\*?\s*\{?\\([A-Za-z]+)\}?\s*", x):
                    (b,), _ = args(x, m.end(), "m")
                    M[m[1]] = (0, None, "\\mathrm{" + b + "}")
                for m in re.finditer(r"\\DeclarePairedDelimiter\s*\{?\\([A-Za-z]+)\}?", x):
                    M.pop(m[1], None)
                    M[m[1]] = (1, None, "\\pairedunknown")
                for m in re.finditer(
                    r"\\(?:NewDocumentCommand|RenewDocumentCommand|DeclareDocumentCommand|DeclareMathSymbol|DeclareMathAccent|let|newcolumntype|def)\s*\{?\\([A-Za-z]+)",
                    x,
                ):
                    if m[1] not in M or "Document" in m[0]:
                        M[m[1]] = (0, None, "\\alteredunknown")
            for w in ("left", "right", "begin", "end", "frac", "sqrt", "text", "mathrm", "mathbf", "label", "big", "Big"):
                M.pop(w, None)
            seg = {}
            at = {}
            hit = collections.defaultdict(list)
            for x in o["F"]:
                C["told"] += 1
                P = [p for p in x["p"] if isinstance(p[0], str) and os.path.normpath(p[0]) in T]
                if not P or not x["m"]:
                    C["without a place"] += 1
                    continue
                w = []
                for p in P:
                    k = os.path.normpath(p[0])
                    if k not in seg:
                        t = T[k][1]
                        seg[k] = segments(t)
                        raw = T[k][0].replace("\r\n", "\n").replace("\r", "\n").encode("utf8").split(b"\n")
                        st = [0]
                        for l in t.split("\n"):
                            st.append(st[-1] + len(l) + 1)
                        at[k] = (st, raw)
                    st, raw = at[k]
                    if p[1] >= len(st):
                        continue
                    # columns count bytes
                    c = len(raw[p[1] - 1][: p[2]].decode("utf8", "ignore")) if p[1] <= len(raw) else p[2]
                    q = st[p[1] - 1] + max(0, c - 1)
                    r = bisect.bisect_right([a for a, *_ in seg[k]], q) - 1
                    w.append((k, r) if r >= 0 and q <= seg[k][r][1] + 1 else None)
                w = [y for y in w if y]
                if not w:
                    C["not found in the source"] += 1
                    continue
                if len(set(w)) > 1:
                    C["over several formulas of the source"] += 1
                    hit[w[0]].append(None)
                    continue
                hit[w[0]].append(x)
            used = set()
            form = {}

            def near(k, r):
                line = T[k][1].count("\n", 0, seg[k][r][0])
                for z in sorted(range(max(0, r - 60), min(len(seg[k]), r + 60)), key=lambda z: abs(z - r)):
                    if z != r:
                        yield (k, z)

            def same(k, z, u):
                if (k, z) not in form:
                    try:
                        form[k, z] = even(rows(Reader(M).seq(seg[k][z][2])))
                    except Exception:
                        form[k, z] = None
                return form[k, z] == u

            for (k, r), X in hit.items():
                a, b, inner, how = seg[k][r]
                if None in X:
                    continue
                C["formulas of the source"] += 1
                line = T[k][1].count("\n", 0, a) + 1
                name = f"{n} {k}:{line}"
                R = Reader(M)
                try:
                    s = rows(R.seq(inner))
                except Unknown as e:
                    C["left out: a command it does not know"] += 1
                    U[str(e)] += 1
                    continue
                except (RecursionError, IndexError, ValueError) as e:
                    C["left out: fault"] += 1
                    U[repr(e)[:60]] += 1
                    continue
                t = []
                for x in X:
                    t += from_mathml(x["m"]) + [";"]
                t = tidy(t)
                t = unnumbered(t, how, inner, s)
                t = tidy(t)
                q = kind(s, t)
                C["compared"] += 1
                if q:
                    # an argument is read at once: its formulas all stand at its end
                    left = []
                    for x in X:
                        u = even(from_mathml(x["m"]))
                        m = next(
                            (g for g in near(k, r) if g not in hit and (k, g[1]) not in hit and g not in used and same(k, g[1], u)), None
                        )
                        if m:
                            used.add(m)
                            C["found beside its place"] += 1
                        else:
                            left.append(x)
                    if len(left) < len(X):
                        t = []
                        for x in left:
                            t += unnumbered(from_mathml(x["m"]), how, inner) + [";"]
                        t = tidy(t)
                        q = kind(s, t) if left else None
                if os.environ.get("DUMP"):
                    pass
                if q is None:
                    C["alike"] += 1
                    continue
                K[re.sub(r"(signs: \w+ ?\w*).*", r"\1", q) if not os.environ.get("FINE") else q].append(
                    (name, inner.strip().replace("\n", " ")[:150], show(s), show(t), q)
                )
    print(dict(C))
    print("unknown:", U.most_common(25))
    N = int(os.environ.get("M", "4"))
    W = os.environ.get("K")
    for k, l in sorted(K.items(), key=lambda x: -len(x[1])):
        if W and W not in k:
            continue
        print(f"\n## {k}: {len(l)} in {len({x[0].split()[0] for x in l})} papers")
        seen = set()
        z = 0
        for x in l:
            p = x[0].split()[0]
            if p in seen and len(seen) < N and len({y[0].split()[0] for y in l}) >= N or z >= N:
                continue
            seen.add(p)
            z += 1
            print("  ", x[0], "|", x[1])
            a, b = even(x[2].split(" ")), even(x[3].split(" "))
            D = [(a[i:j], b[k:l]) for o, i, j, k, l in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes() if o != "equal"]
            print("       D", str(D)[:200])
            print("       S", x[2][:160])
            print("       T", x[3][:160] + ("   [" + x[4] + "]" if "sign" in k else ""))


r = random.Random(5)


def leaf(t):
    return [i for i, x in enumerate(t) if (x[0] != "<" or x == "<") and x not in (">", "/", ";")]


def mut(t):
    t = list(t)
    L = leaf(t)
    if len(L) < 3:
        return None
    k = r.choice(["sign lost", "sign twice", "two signs changed over", "part lost", "over into under", "index as power", "another letter"])
    if k == "sign lost":
        t.pop(r.choice(L))
    elif k == "sign twice":
        i = r.choice(L)
        t.insert(i, t[i])
    elif k == "two signs changed over":
        i, j = r.sample(L, 2)
        if t[i] == t[j]:
            return None
        t[i], t[j] = t[j], t[i]
    elif k == "another letter":
        M = [i for i in L if t[i].isalpha() and t[i].isascii()]
        if not M:
            return None
        i = r.choice(M)
        t[i] = "q" if t[i] != "q" else "z"
    elif k == "part lost":
        P = [i for i, x in enumerate(t) if x in ("<_", "<^")]
        if not P:
            return None
        i = r.choice(P)
        d = 0
        for j in range(i, len(t)):
            d += (t[j][0] == "<" and len(t[j]) > 1) - (t[j] == ">")
            if not d:
                break
        del t[i : j + 1]
    elif k == "over into under":
        P = [i for i, x in enumerate(t) if x == "/" and i and t[i - 1] not in ("<F", "<R") and i + 1 < len(t)]
        if not P:
            return None
        i = r.choice(P)
        if t[i - 1] == ">" or t[i - 1][0] == "<":
            return None
        t[i - 1], t[i] = t[i], t[i - 1]
    else:
        P = [i for i, x in enumerate(t) if x in ("<_", "<^")]
        if not P:
            return None
        i = r.choice(P)
        t[i] = "<^" if t[i] == "<_" else "<_"
    return k, t


def misheard(alt):
    w = alt.split(" ")
    k = r.choice(["word lost", "word twice", "two words changed over", "another letter", "letter lost", "sub and superscript"])
    w2 = list(w)
    if k == "word lost":
        w2.pop(r.randrange(len(w)))
    elif k == "word twice":
        i = r.randrange(len(w))
        w2.insert(i, w[i])
    elif k == "two words changed over":
        i, j = r.sample(range(len(w)), 2)
        if w[i].strip(",") == w[j].strip(","):
            return None
        w2[i], w2[j] = w2[j], w2[i]
    elif k == "sub and superscript":
        P = [i for i, y in enumerate(w) if y in ("sub", "superscript")]
        if not P:
            return None
        i = r.choice(P)
        w2[i] = "superscript" if w[i] == "sub" else "sub"
    else:
        P = [i for i, y in enumerate(w) if len(y.strip(",")) == 1 and y[0].isalpha()]
        if not P:
            return None
        i = r.choice(P)
        if k == "letter lost":
            w2.pop(i)
        else:
            w2[i] = "q" if w[i][0] != "q" else "z"
    return " ".join(w2)


def plant(files, many=500):
    import formulawords as W

    F = [x for f in files for o in json.load(open(f)) for x in o.get("F", []) if x["m"] and len(x["alt"]) > 14]
    r.shuffle(F)
    C = collections.Counter()
    for x in F:
        if C["planted in the MathML"] >= many:
            break
        t = from_mathml(x["m"])
        m = mut(t)
        if m and not kind(t, t):
            C["planted in the MathML"] += 1
            C["found in the MathML"] += bool(kind(t, m[1]))
    for x in F[::-1]:
        if C["planted in the words"] >= many:
            break
        t = from_mathml(x["m"])
        if W.match(t, x["alt"]) != ([], []):
            continue
        y = misheard(x["alt"])
        if y:
            C["planted in the words"] += 1
            C["found in the words"] += W.match(t, y) != ([], []) or W.capitals(y) != W.capitals(x["alt"])
    print(dict(C))


if __name__ == "__main__":
    (plant if os.environ.get("MUT") else main)(sys.argv[1:])
