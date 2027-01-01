"""Reads tables from LaTeX source by itself: rows by \\\\, cells by &, \\multicolumn, \\multirow, lines."""

import re, os, glob, unicodedata, difflib

ENV = r"tabular\*?|tabularx|tabulary|longtable|xltabular|supertabular|tblr|longtblr|talltblr|booktabs|longtabs|talltabs|NiceTabular\*?|NiceTabularX|deluxetable\*?|xtabular|mpsupertabular|TAB|array"
ENV_RE = re.compile(r"\\begin\s*\{(" + ENV + r")\}")


def load(p):
    b = open(p, "rb").read()
    try:
        t = b.decode("utf8")
    except UnicodeDecodeError:
        t = b.decode("latin1")
    t = t.replace("\r\n", "\n").replace("\r", "\n")
    out = []
    for l in t.split("\n"):
        m = re.search(r"(?<!\\)(?:\\\\)*%", l)
        # a comment takes the line end with it
        out.append(l if not m else l[: m.end() - 1] + "\0")
    s = "\n".join(out)
    return re.sub(r"\0\n[ \t]*", lambda m: "\1", s).replace("\0", "")  # \1: a line end that is gone


def gone(t):
    """what is taken out leaves its line ends, so that the lines keep their numbers"""
    return re.sub(r"[^\n\1]", "", t)


def live(t):
    t = re.sub(r"\\end\s*\{document\}.*", "", t, flags=re.S)
    # \iffalse .. \fi with nested ifs
    while True:
        m = re.search(r"\\iffalse(?![A-Za-z])", t)
        if not m:
            break
        d = 1
        e = len(t)
        for x in re.compile(r"\\(if[a-zA-Z@]*|fi|else)(?![A-Za-z@])").finditer(t, m.end()):
            if x[1] == "fi":
                d -= 1
            elif x[1] == "else":
                if d == 1:
                    d = 0
            elif x[1] not in ("iff", "ifthenelse"):
                d += 1
            if not d:
                e = x.end()
                break
        t = t[: m.start()] + gone(t[m.start() : e]) + t[e:]
    t = re.sub(r"\\begin\s*\{comment\}.*?\\end\s*\{comment\}", lambda m: gone(m[0]), t, flags=re.S)
    return re.sub(
        r"\\begin\s*\{(verbatim\*?|lstlisting|minted|Verbatim|BVerbatim|filecontents\*?)\}.*?\\end\s*\{\1\}",
        lambda m: (
            gone(m[0]) if "caption" not in m[0][:300] else m[0].split("\n")[0] + gone(m[0][m[0].find("\n") :]) if "\n" in m[0] else m[0]
        ),
        t,
        flags=re.S,
    )


def lines_at(t):
    n = [0]
    for i, c in enumerate(t):
        if c in "\n\1":
            n.append(i + 1)
    return n


def group(t, i, o="{", c="}"):
    """end of the group that opens at i"""
    d = 0
    j = i
    while j < len(t):
        if t[j] == "\\":
            j += 2
            continue
        if o != "{" and t[j] == "{":
            j = group(t, j)
            continue
        if t[j] == o:
            d += 1
        elif t[j] == c:
            d -= 1
            if not d:
                return j + 1
        j += 1
    return len(t)


def skip(t, i):
    while i < len(t) and t[i] in " \t\n\1":
        i += 1
    return i


def args(t, i, spec):
    """spec: 'o' optional, 'm' mandatory, 's' star, 'p' (..)"""
    out = []
    for k in spec:
        j = skip(t, i)
        if k == "s":
            out.append(j < len(t) and t[j] == "*")
            i = j + 1 if out[-1] else i
        elif k in "op":
            a, b = ("[", "]") if k == "o" else ("(", ")")
            if j < len(t) and t[j] == a:
                e = group(t, j, a, b)
                out.append(t[j + 1 : e - 1])
                i = e
            else:
                out.append(None)
        else:
            if j < len(t) and t[j] == "{":
                e = group(t, j)
                out.append(t[j + 1 : e - 1])
                i = e
            elif j < len(t):
                m = re.compile(r"\\[A-Za-z@]+|\\.|.", re.S).match(t, j)
                out.append(m[0])
                i = m.end()
            else:
                out.append("")
    return out, i


def macros(texts):
    M = {}
    for t in texts:
        for m in re.finditer(
            r"\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand)\s*\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))", t
        ):
            (n, d, b), _ = args(t, m.end(), "oom")
            try:
                n = int(n or 0)
            except ValueError:
                continue
            M[m[1] or m[2]] = (n, d, b)
        for m in re.finditer(r"\\def\s*\\([A-Za-z@]+)((?:#\d)*)\s*(?=\{)", t):
            (b,), _ = args(t, m.end(), "m")
            M[m[1]] = (m[2].count("#"), None, b)
    return M


KEEP = set(
    "multicolumn multirow textbf textit emph cite citep citet ref label hline midrule toprule bottomrule cmidrule cline rowcolor cellcolor color textcolor begin end makecell shortstack thead tiny scriptsize footnotesize small normalsize large Large LARGE huge Huge caption footnote thanks item bf it rm sf tt sc em section subsection paragraph".split()
)


def expand(t, M, depth=0):
    if depth > 7:
        return t
    hit = False
    out = []
    i = 0
    for m in re.finditer(r"\\([A-Za-z@]+)", t):
        if m.start() < i or m[1] not in M or m[1] in KEEP:
            continue
        if m.start() and t[m.start() - 1] == "\\" and (len(re.search(r"\\*$", t[: m.start()])[0]) % 2):
            continue
        n, d, b = M[m[1]]
        e = m.end()
        if n:
            a, e = args(t, e, ("o" if d is not None else "m") + "m" * (n - 1))
            if d is not None and a[0] is None:
                a[0] = d
            for k, v in enumerate(a):
                b = b.replace("#%d" % (k + 1), v or "")
        else:
            e2 = skip(t, e)
            if t[e:e2] and not t[e2 : e2 + 1] == "{":
                pass
        out.append(t[i : m.start()])
        out.append(b + (" " if re.search(r"\\[A-Za-z]+$", b) else ""))
        i = e
        hit = True
    out.append(t[i:])
    t = "".join(out)
    return expand(t, M, depth + 1) if hit else t


def split(t):
    """rows of cells, with what stands between"""
    rows = [[]]
    i = 0
    s = 0
    env = 0
    math = False
    ends = []
    while i < len(t):
        c = t[i]
        if c == "\\":
            m = re.compile(r"\\([A-Za-z@]+|.)", re.S).match(t, i)
            if not m:
                break
            w = m[1]
            if w == "begin":
                env += 1
                i = m.end()
                continue
            if w == "end":
                env -= 1
                i = m.end()
                continue
            if (w == "\\" or w in ("tabularnewline", "cr")) and not env:
                rows[-1].append(t[s:i])
                i = m.end()
                (st, o), i2 = args(t, i, "so")
                # [2] on the next line is text of a cell only after a real blank line
                if o is not None and not re.match(r"\s*-?[\d.]|\s*\\", o):
                    i2 = i
                i = i2
                rows.append([])
                s = i
                continue
            if w == "verb":
                j = i + 5
                k = t.find(t[j], j + 1)
                i = k + 1 if k > 0 else m.end()
                continue
            i = m.end()
            continue
        if c == "{":
            i = group(t, i)
            continue
        if c == "&" and not env:
            rows[-1].append(t[s:i])
            i += 1
            s = i
            continue
        i += 1
    rows[-1].append(t[s:])
    return rows


BETWEEN = re.compile(
    r"\s*(?:\\(hline|colrule|botrule|toprule|midrule|bottomrule|hdashline|firsthline|lasthline|Xhline|specialrule|thickhline|cline|cmidrule|cdashline|addlinespace|rowcolor|rowfont|noalign|morecmidrules|endhead|endfirsthead|endfoot|endlastfoot|label|vspace|vskip|arrayrulecolor|nopagebreak|pagebreak|newpage|centering|raggedright|small|footnotesize|scriptsize|bigstrut|tablehead|tabletail|noindent|Tstrut|Bstrut|colhead|startdata|enddata|hhline|SetCell|setcounter|gdef|global)(?![A-Za-z@]))"
)
SPEC = dict(
    toprule="o",
    midrule="o",
    bottomrule="o",
    hdashline="o",
    Xhline="m",
    specialrule="mmm",
    cline="m",
    cmidrule="opm",
    cdashline="mo",
    addlinespace="o",
    rowcolor="omoo",
    rowfont="om",
    noalign="m",
    label="m",
    vspace="sm",
    arrayrulecolor="om",
    hhline="m",
    setcounter="mm",
)
FULL = {
    "hline",
    "colrule",
    "botrule",
    "toprule",
    "midrule",
    "bottomrule",
    "hdashline",
    "firsthline",
    "lasthline",
    "Xhline",
    "specialrule",
    "thickhline",
    "hhline",
}
GONE = dict(
    cite="oom",
    citep="oom",
    citet="oom",
    citealp="oom",
    citealt="oom",
    citeauthor="oom",
    citeyear="oom",
    parencite="oom",
    textcite="oom",
    autocite="oom",
    footnotemark="o",
    footnote="om",
    tnote="m",
    tablefootnote="om",
    ref="m",
    eqref="m",
    cref="m",
    Cref="m",
    autoref="m",
    pageref="m",
    cellcolor="omoo",
    rowcolor="omoo",
    color="om",
    label="m",
    vspace="sm",
    hspace="sm",
    includegraphics="oom",
    setlength="mm",
    fontsize="mm",
    selectfont="",
    rule="omm",
    definecolor="mmm",
    hypersetup="m",
    phantom="m",
    hphantom="m",
    vphantom="m",
    arraystretch="",
    columncolor="om",
    cline="m",
    cmidrule="opm",
    SetCell="om",
    thanks="m",
    index="m",
    ding="m",
    usym="m",
    symbol="m",
    tikz="oo",
    pgfsetlinewidth="m",
    begin="mo",
    end="m",
    usefont="mmmm",
    linespread="m",
    raisebox0="",
)
DROP1 = dict(
    textcolor="om",
    colorbox="om",
    scalebox="mo",
    resizebox="smm",
    raisebox="moo",
    rotatebox="om",
    makebox="oo",
    parbox="ooom",
    adjustbox="m",
    multirowcell="mo",
    href="m",
    fcolorbox="omm",
    framebox="oo",
    colorcell="m",
    diagbox="o",
    stackrel="",
    overset="",
    makecell="so",
    shortstack="o",
    thead="o",
    multicolumn="mm",
    multirow="omom",
    rothead="o",
    hyperref="o",
    begingroup="",
    texorpdfstring0="",
    textls="o",
    fontfamily="m",
)


def plain(t, depth=0):
    """what a cell prints, about; \\2 where words come from elsewhere"""
    out = []
    i = 0
    while i < len(t):
        c = t[i]
        if c == "\\":
            m = re.compile(r"\\([A-Za-z@]+|.)", re.S).match(t, i)
            if not m:
                break
            w = m[1]
            i = m.end()
            if w in GONE:
                a, i = args(t, i, GONE[w])
                if w in ("begin",) and a and a[0] in ("tabular", "tabular*", "minipage", "tabularx", "array"):
                    _, i = args(t, i, "m")
                if re.match(".*(cite|ref|foot|tnote|graph)", w):
                    out.append("\2")
                continue
            if w in DROP1:
                _, i = args(t, i, DROP1[w])
                continue
            if w == "verb":
                k = t.find(t[i], i + 1)
                out.append(t[i + 1 : k])
                i = k + 1
                continue
            if w in ("num", "SI", "qty", "ang", "si", "unit"):
                _, i = args(t, i, "o")
                continue
            if w in (
                "log",
                "ln",
                "min",
                "max",
                "sup",
                "inf",
                "exp",
                "sin",
                "cos",
                "tan",
                "det",
                "lim",
                "Pr",
                "dim",
                "ker",
                "arg",
                "deg",
                "gcd",
                "limsup",
                "liminf",
                "argmax",
                "argmin",
            ):
                out.append(w)
                continue
            if w in ("AA", "aa", "ss", "ae", "AE", "oe", "OE", "o", "O", "l", "L", "i", "j"):
                out.append({"ss": "ß"}.get(w, w))
                continue
            if w == "LaTeX":
                out.append("LATEX")
                continue
            if w == "TeX":
                out.append("TEX")
                continue
            if len(w) == 1 and not w.isalpha():
                if w in "%&#_$":
                    out.append(w)
                elif w in ",;: ":
                    out.append(" ")
                continue
            out.append(" " if w[0].isalpha() else "")
            continue
        if c not in "{}$~\1":
            out.append(c)
        elif c in "~\1":
            out.append(" ")
        i += 1
    return "".join(out)


def norm(s):
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if c.isascii() and c.isalnum()).lower()


DRAW = re.compile(r"\\begin\s*\{(tikzpicture|pspicture|picture|circuitikz|xy)\*?\}.*?\\end\s*\{\1\*?\}", re.S)


def cell(t):
    t0 = t
    t = DRAW.sub(r"\\includegraphics{x}", t)
    c = {"w": 1, "h": 1, "raw": t.strip()}
    m = re.match(r"\s*\{?\s*\\multicolumn(?![a-z])", t)
    m2 = re.search(r"\\multicolumn(?![A-Za-z])", t)
    if m2:
        a, _ = args(t, m2.end(), "mmm")
        try:
            c["w"] = int(a[0])
        except ValueError:
            pass
    m = re.search(r"\\multi?row(?:cell|thead)?(?![A-Za-z])", t)
    if m:
        a, _ = args(t, m.end(), "omomom" if "cell" not in m[0] and "thead" not in m[0] else "m")
        n = a[1] if len(a) > 1 else a[0]
        mm = re.match(r"\s*(-?\d+)", n or "")
        if mm:
            c["h"] = int(mm[1])
    c["t"] = re.sub(r"(?<![A-Za-z\d.])-?\s*(?:\d+\.?\d*|\.\d+)\s*(?:pt|bp|em|ex)(?![a-z])", " ", plain(t))
    c["n"] = norm(c["t"])
    c["wild"] = "\2" in c["t"]
    c["vis"] = (
        bool(c["n"])
        or bool(re.search(r"[^\s\2]", c["t"]))
        or bool(
            re.search(
                r"\\(?:checkmark|cmark|xmark|times|ding|usym|faCheck|faTimes|infty|dots|ldots|cdots|surd|bullet|circ|uparrow|downarrow|dagger|star|ast|pm|textemdash|textendash|textdagger|[a-zA-Z]*mark)(?![A-Za-z])",
                t,
            )
        )
        or bool(
            re.search(
                r"\\(?:alpha|beta|gamma|delta|lambda|mu|sigma|tau|theta|rho|phi|psi|omega|eta|epsilon|varepsilon|Delta|Sigma|includegraphics|cite)",
                t,
            )
        )
    )
    return c


def spans(x):
    m = re.search(r"\\SetCell\s*\[([^\]]*)\]\s*(?=\{)", x)
    if m:
        n = lambda k: int((re.search(k + r"\s*=\s*(\d+)", m[1]) or [0, 1])[1])
        _, e = args(x, m.end(), "m")
        return x[: m.start()] + x[e:], (n("r"), n("c"))
    m = re.search(r"\\Block\s*(?:\[[^\]]*\])?\s*\{(\d+)-(\d+)\}\s*(?:<[^>]*>)?", x)
    if m:
        return x[: m.start()] + x[m.end() :], (int(m[1]), int(m[2]))
    return x, None


def table(t, env):
    """[{cells,lines:[full lines above],mark}], rows with something in them"""
    rows = []
    full = 0
    part = 0
    out = []
    for k, r in enumerate(split(t)):
        first = r[0]
        while True:
            m = BETWEEN.match(first)
            if not m:
                break
            w = m[1]
            a, e = args(first, m.end(), SPEC.get(w, ""))
            if w in FULL or (w == "noalign" and "\\hrule" in a[0]):
                full += 1
            elif w in ("cline", "cmidrule", "cdashline"):
                part += 1
            elif w in ("endhead", "endfirsthead", "endfoot", "endlastfoot"):
                out.append({"mark": w})
            first = first[e:]
        cap = re.match(r"\s*\\caption(?![a-z])", first)
        if cap:
            out.append({"mark": "caption"})
            continue
        r = [first] + r[1:]
        cs = []
        col = 0
        gone = 0
        for x in r:
            # \SetCell and \Block leave the cells they cover in the source
            if gone:
                gone -= 1
                if not norm(plain(x)):
                    continue
            x, span = spans(x)
            c = cell(x)
            if span:
                c["h"], c["w"] = span
                gone = c["w"] - 1
            c["c"] = col
            col += c["w"]
            cs.append(c)
        if not any(c["vis"] or c["wild"] for c in cs):
            continue
        out.append({"cells": cs, "full": full, "part": part})
        full = part = 0
    if full:
        out.append({"mark": "line"})
    return out


def tables(t, M):
    """[(start,line,env,rows)] of the outer tables of a file"""
    at = lines_at(t)
    import bisect

    res = []
    i = 0
    while True:
        m = ENV_RE.search(t, i)
        if not m:
            break
        e = m[1]
        j = m.end()
        d = 1
        for x in re.compile(r"\\(begin|end)\s*\{" + re.escape(e) + r"\}").finditer(t, j):
            d += 1 if x[1] == "begin" else -1
            if not d:
                break
        else:
            break
        end = x.start()
        if e == "array":
            i = m.end()
            continue
        spec = {
            "tabular*": "mom",
            "tabularx": "mom",
            "tabulary": "mom",
            "xltabular": "omm",
            "NiceTabular": "omo",
            "NiceTabular*": "momo",
            "NiceTabularX": "momo",
            "tblr": "om",
            "longtblr": "om",
            "talltblr": "om",
            "booktabs": "om",
            "longtabs": "om",
            "talltabs": "om",
        }.get(e, "om")
        a, b = args(t, j, spec)
        body = expand(t[b:end], M)
        if e in ("supertabular", "mpsupertabular", "xtabular"):
            # its head stands before it, in a command
            heads = list(re.finditer(r"\\table(?:first)?head(?![A-Za-z])", t[: m.start()]))
            if heads:
                body = args(t, heads[-1].end(), "m")[0][0] + body
        res.append(
            {
                "pos": m.start(),
                "line": bisect.bisect_right(at, m.start()),
                "endline": bisect.bisect_right(at, end),
                "env": e,
                "spec": a,
                "rows": table(body, e),
                "nestedtab": bool(ENV_RE.search(body)),
            }
        )
        i = x.end()
    return res
