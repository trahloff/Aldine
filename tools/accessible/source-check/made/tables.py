"""made/tables.py OUT SEED DOCUMENTS [odd]: tables by chance, with rows, heads, groups and lines of all kinds;
with odd also those that few papers have."""

import random, sys, os

OUT = sys.argv[1] + "/"
seed0, ndoc, ntab = int(sys.argv[2]), int(sys.argv[3]), 10
W = "mill river stone wheel barn field cart sack flour bread oak elm gate road hill vale farm yard horse rope lamp well tower bridge meadow".split()
A = "Upper Lower Old New Red Blue North South East West Long Short Dry Wet First Second Third".split()
UN = ["kg", "m", "s", "EUR", "\\%", "km", "h", "$\\mu$m"]


def pick(r, *w):
    return r.choice(w)


def name(r):
    return r.choice(A) + " " + r.choice(W)


def value(r, kind):
    n = lambda: "%d" % r.randint(1, 999)
    d = lambda: "%.*f" % (r.choice([1, 2, 2, 3]), r.random() * r.choice([1, 10, 100]))
    if kind == "int":
        return n()
    if kind == "dec":
        return d()
    if kind == "pm":
        return r.choice(["$%s \\pm %s$", "%s $\\pm$ %s", "%s\\,$\\pm$\\,%s"]) % (d(), "%.2f" % r.random())
    if kind == "pct":
        return r.choice([d() + "\\%", n() + " \\%"])
    if kind == "par":
        return d() + " (" + d() + ")"
    if kind == "big":
        return r.choice(["%d,%03d", "%d{,}%03d", "%d\\,%03d"]) % (r.randint(1, 99), r.randint(0, 999))
    if kind == "sci":
        return "$%s \\times 10^{-%d}$" % (d(), r.randint(2, 9))
    if kind == "lt":
        return "$<%s$" % d()
    if kind == "range":
        return "%d--%d" % (r.randint(1, 9), r.randint(10, 60))
    if kind == "neg":
        return "$-%s$" % d()
    if kind == "sign":
        return r.choice(["\\checkmark", "$\\times$", "\\checkmark", "--"])
    if kind == "word":
        return r.choice(["grinds rye", "sells flour", "stands still", "is closed", "open daily", "needs water"])
    if kind == "math":
        return r.choice(["$x_{%d}$", "$\\alpha_{%d}$", "$n=%d$", "$O(n^{%d})$"]) % r.randint(1, 9)
    if kind == "sent":
        return r.choice(
            [
                "The %s stands by the %s and is closed in winter.",
                "A %s for the %s, which the miller keeps dry.",
                "Sold to the %s in May; the %s stays.",
            ]
        ) % (r.choice(W), r.choice(W))
    if kind == "star":
        return d() + r.choice(["$^{*}$", "$^{**}$", "$^{***}$", "*", "**", ""])
    if kind == "arrow":
        return d() + r.choice([" $\\uparrow$", " $\\downarrow$", ""])
    if kind == "frac":
        return "%d/%d" % (r.randint(1, 40), r.randint(41, 90))


def table(r, k):
    if EXO and r.random() < 0.75:
        return exo(r, k)
    return table0(r, k)


ODD = """S S dot pmcol gapcol gapcol panels panels notes three side nested pad handname handname headagain block sub wide
comment addspace rowname2 thick transposed longname unitsrow emptyhead sumcols brace groupmid mathnames indent2 starhead"""


def exo(r, k):
    f = r.choice(ODD.split() + ["dash"] * 3 if DASHED else ODD.split() + ["colcolor"])
    n = lambda a=1, b=999: "%d" % r.randint(a, b)
    d = lambda: "%.2f" % (r.random() * r.choice([1, 10, 100]))
    nb = r.randint(3, 7)
    book = r.random() < 0.6
    T, M, B = ("\\toprule", "\\midrule", "\\bottomrule") if book else ("\\hline",) * 3
    H = ["Rye", "Oats", "Bran", "Load", "Share", "Time", "Price"]
    r.shuffle(H)
    nc = r.randint(2, 5)
    rows = lambda m, c: [" & ".join([name(r)] + [d() for _ in range(c)]) + "\\\\" for _ in range(m)]
    cap = "\\caption{%s of the %s, table %d of this paper.}\n" % (r.choice(["Sacks", "Loads"]), r.choice(W), k)
    tab = lambda sp, l: "\\begin{tabular}{%s}\n%s\n\\end{tabular}\n" % (sp, "\n".join(l))
    fl = lambda t: "\\begin{table}[p]\\centering\n%s\\end{table}\n" % (cap + t if r.random() < 0.7 else t + cap)
    h = "Mill & " + " & ".join(H[:nc]) + "\\\\"
    if f == "S":
        x = [
            " & ".join(
                [name(r)] + [r.choice([d(), d() + " \\pm " + "0.%02d" % r.randint(1, 99), "-" + d(), "{--}", d()]) for _ in range(nc)]
            )
            + "\\\\"
            for _ in range(nb)
        ]
        return fl(
            tab("l" + "S[table-format=-3.2(2)]" * nc, [T, "{Mill} & " + " & ".join("{%s}" % q for q in H[:nc]) + "\\\\", M] + x + [B])
        )
    if f == "dot":
        x = [" & ".join([name(r)] + [d().replace(".", " & ") for _ in range(nc)]) + "\\\\" for _ in range(nb)]
        return fl(
            tab("l" + "r@{.}l" * nc, [T, "Mill & " + " & ".join("\\multicolumn{2}{c}{%s}" % q for q in H[:nc]) + "\\\\", M] + x + [B])
        )
    if f == "pmcol":
        x = [" & ".join([name(r)] + [d() + " & " + "0.%02d" % r.randint(1, 99) for _ in range(nc)]) + "\\\\" for _ in range(nb)]
        return fl(
            tab(
                "l" + "r@{\\,$\\pm$\\,}l" * nc,
                [T, "Mill & " + " & ".join("\\multicolumn{2}{c}{%s}" % q for q in H[:nc]) + "\\\\", M] + x + [B],
            )
        )
    if f == "gapcol":
        x = [" & ".join([name(r), d(), d(), "", d(), d()]) + "\\\\" for _ in range(nb)]
        return fl(
            tab(
                "lcc" + r.choice(["c", "p{1mm}", "@{\\hspace{4mm}}c"]) + "cc",
                [
                    T,
                    " & \\multicolumn{2}{c}{%s} & & \\multicolumn{2}{c}{%s}\\\\ \\cline{2-3}\\cline{5-6}" % (name(r), name(r)),
                    "Mill & %s & %s & & %s & %s\\\\" % tuple(H[:4]),
                    M,
                ]
                + x
                + [B],
            )
        )
    if f == "panels":
        sp = r.choice(
            [
                "\\multicolumn{%d}{l}{\\textit{Panel %s: %s}}\\\\",
                "\\multicolumn{%d}{c}{Panel %s. %s}\\\\" + M,
                M + "\\multicolumn{%d}{l}{\\textbf{Panel %s: %s}}\\\\" + M,
            ]
        )
        l = [T, h] + ([M] if not sp.startswith(M) else [])
        for q in "AB" if r.random() < 0.6 else "ABC":
            l += [sp % (nc + 1, q, name(r))] + rows(r.randint(2, 3), nc)
        return fl(tab("l" + "c" * nc, l + [B]))
    if f == "notes":
        return fl(
            tab(
                "l" + "r" * nc,
                [T, h, M]
                + rows(nb, nc)
                + [B, "\\multicolumn{%d}{l}{\\footnotesize Note: the %s was closed in May.}\\\\" % (nc + 1, r.choice(W))],
            )
        )
    if f == "three":
        x = rows(nb, nc)
        x[0] = x[0].replace(" &", "\\tnote{a} &", 1)
        x[-1] = x[-1].replace("\\\\", "\\tnote{b}\\\\")
        return (
            "\\begin{table}[p]\\centering\n\\begin{threeparttable}"
            + cap
            + tab("l" + "c" * nc, [T, h, M] + x + [B])
            + "\\begin{tablenotes}\\item[a] In winter.\\item[b] By hand.\\end{tablenotes}\\end{threeparttable}\\end{table}\n"
        )
    if f == "side":
        a, b = [tab("l" + "c" * 2, [T, "Mill & %s & %s\\\\" % (H[i], H[i + 1]), M] + rows(nb, 2) + [B]) for i in (0, 2)]
        return fl(
            r.choice(
                [
                    "\\begin{minipage}{.45\\textwidth}\\centering %s\\end{minipage}\\hfill\\begin{minipage}{.45\\textwidth}\\centering %s\\end{minipage}\n",
                    "%s\\quad\n%s",
                    "%s\n\\vspace{2mm}\n\n%s",
                ]
            )
            % (a, b)
        )
    if f == "nested":
        x = rows(nb, nc)
        x[1] = x[1].replace(" &", " & \\begin{tabular}{@{}c@{}}%s\\\\%s\\end{tabular} %%" % (d(), d()), 1).replace("%%", "%")
        x[1] = (
            " & ".join([name(r), "\\begin{tabular}{@{}c@{}}%s\\\\(%s)\\end{tabular}" % (d(), d())] + [d() for _ in range(nc - 1)]) + "\\\\"
        )
        return fl(
            tab(
                "l" + "c" * nc,
                [
                    T,
                    " & ".join(["Mill"] + ["\\begin{tabular}[c]{@{}c@{}}%s\\\\(%s)\\end{tabular}" % (q, r.choice(UN)) for q in H[:nc]])
                    + "\\\\",
                    M,
                ]
                + x
                + [B],
            )
        )
    if f == "dash":
        x = rows(nb, nc)
        x[1] += "\\hdashline"
        return fl(tab("l" + "c" * nc, [T, h, M] + x + [B]))
    if f == "pad":
        x = [
            " & ".join(
                [name(r)]
                + [
                    r.choice(["\\phantom{0}%s", "\\hphantom{-}%s", "%s\\phantom{$^*$}", "\\ %s", "~%s", "{}%s", "$%s$", "$\\phantom{0}%s$"])
                    % d()
                    for _ in range(nc)
                ]
            )
            + "\\\\"
            for _ in range(nb)
        ]
        return fl(tab("l" + "c" * nc, [T, h, M] + x + [B]))
    if f == "handname":
        x = []
        for i in range(nb):
            a, b = r.choice(A), r.choice(W)
            x.append("%s & " % a + " & ".join(d() for _ in range(nc)) + "\\\\")
            if r.random() < 0.4:
                x.append(r.choice(["(by the %s)", "\\quad and the %s", "of the %s"]) % b + " &" * nc + "\\\\")
        return fl(tab("l" + "c" * nc, [T, h, M] + x + [B]))
    if f == "headagain":
        return fl(
            tab("l" + "c" * nc, [T, h, M] + rows(3, nc) + [M, "Mill & " + " & ".join(reversed(H[:nc])) + "\\\\", M] + rows(3, nc) + [B])
        )
    if f == "block":
        x = [
            "\\multirow{2}{*}{%s} & \\multicolumn{2}{c}{\\multirow{2}{*}{closed}} & %s\\\\" % (name(r), d()),
            " & \\multicolumn{2}{c}{} & %s\\\\" % d(),
        ]
        return fl(tab("lccc", [T, "Mill & %s & %s & %s\\\\" % tuple(H[:3]), M] + rows(2, 3) + x + rows(2, 3) + [B]))
    if f == "sub":
        a, b = [tab("l" + "c" * 2, [T, "Mill & %s & %s\\\\" % (H[i], H[i + 1]), M] + rows(nb, 2) + [B]) for i in (0, 2)]
        return fl("\\subfloat[Of the %s.]{%s}\\quad\\subfloat[Of the %s.]{%s}\n" % (r.choice(W), a, r.choice(W), b))
    if f == "wide":
        nc = 9
        hh = "Mill & " + " & ".join("%s %d" % (r.choice(H), i) for i in range(nc)) + "\\\\"
        return fl("\\resizebox{\\textwidth}{!}{%s}\n" % tab("l" + "c" * nc, [T, hh, M] + rows(nb, nc) + [B]))
    if f == "comment":
        x = rows(nb, nc)
        x[1] = "% " + x[1]
        x[2] = x[2].replace(" & ", " & % a note\n ", 1)
        return fl(tab("l" + "c" * nc, [T, h, M] + x + [B]))
    if f == "addspace":
        x = rows(nb, nc)
        x[1] += "[1ex]"
        x[0] += "\\addlinespace[2pt]"
        x[2] = "\\noalign{\\smallskip} " + x[2]
        return fl(tab("l" + "c" * nc, [T, h, M] + x + [B]))
    if f == "rowname2":
        x = ["%s & %s & " % (r.choice(A), r.choice(W)) + " & ".join(d() for _ in range(nc)) + "\\\\" for _ in range(nb)]
        return fl(tab("ll" + "c" * nc, [T, "Valley & Mill & " + " & ".join(H[:nc]) + "\\\\", M] + x + [B]))
    if f == "colcolor":
        return fl(tab("l>{\\columncolor{gray!20}}c" + "c" * (nc - 1), [T, h, M] + rows(nb, nc) + [B]))
    if f == "thick":
        return fl(
            tab(
                "l" + "c" * nc,
                ["\\specialrule{1pt}{0pt}{0pt}", h, "\\specialrule{.5pt}{1pt}{1pt}"] + rows(nb, nc) + ["\\specialrule{1pt}{0pt}{0pt}"],
            )
        )
    if f == "transposed":
        return fl(tab("l|" + "c" * nc, [T] + rows(nb, nc) + [B]))
    if f == "longname":
        x = [
            "The %s by the %s, which stands in the %s of the %s & " % tuple(r.sample(W, 4)) + " & ".join(d() for _ in range(nc)) + "\\\\"
            for _ in range(nb)
        ]
        return fl(tab("p{4cm}" + "c" * nc, [T, h, M] + x + [B]))
    if f == "unitsrow":
        return fl(
            tab("l" + "c" * nc, [T, h, " & " + " & ".join("[%s]" % r.choice(UN) for _ in range(nc)) + "\\\\", M] + rows(nb, nc) + [B])
        )
    if f == "emptyhead":
        return fl(tab("l" + "c" * nc, [T, " & " + " & ".join(H[:nc]) + "\\\\", M] + rows(nb, nc) + [B]))
    if f == "sumcols":
        x = [" & ".join([name(r)] + [n() for _ in range(nc)] + ["\\textbf{%s}" % n()]) + "\\\\" for _ in range(nb)]
        return fl(tab("l" + "c" * nc + "|c", [T, h[:-2] + " & Sum\\\\", M] + x + [B]))
    if f == "brace":
        x = [
            " & ".join([name(r)] + [r.choice(["{%s}", "{\\small %s}", "{{%s}}", "\\text{%s}", "\\mbox{%s}"]) % d() for _ in range(nc)])
            + "\\\\"
            for _ in range(nb)
        ]
        return fl(tab("l" + "c" * nc, [T, h, M] + x + [B]))
    if f == "groupmid":
        l = [T, h, M]
        for g in range(r.randint(2, 3)):
            m = r.choice([1, 3, 3, 5])
            x = rows(m, nc)
            l += [(name(r) if i == m // 2 else "") + " & " + y for i, y in enumerate(x)] + [M]
        return fl(tab("ll" + "c" * nc, [T, "Valley & " + h] + l[2:-1] + [B]))
    if f == "mathnames":
        x = [
            " & ".join(["$%s_{%d}$" % (r.choice(["\\alpha", "\\beta", "k", "x"]), i)] + [d() for _ in range(nc)]) + "\\\\"
            for i in range(nb)
        ]
        return fl(tab("l" + "c" * nc, [T, h, M] + x + [B]))
    if f == "indent2":
        x = []
        for g in range(2):
            x += [name(r) + " &" * nc + "\\\\"] + ["\\hspace{3mm}" + y for y in rows(r.randint(2, 3), nc)]
        return fl(tab("l" + "c" * nc, [T, h, M] + x + [B]))
    if f == "starhead":
        return fl(
            tab(
                "l" + "c" * nc,
                [T, "Mill & " + " & ".join(q + r.choice(["$^a$", "$\\uparrow$", "*", "$_{max}$", ""]) for q in H[:nc]) + "\\\\", M]
                + rows(nb, nc)
                + [B],
            )
        )


def table0(r, k):
    nc = r.randint(2, 7)
    nb = r.randint(3, 11) if r.random() < 0.7 else r.randint(12, 26)
    book = r.random() < 0.55
    env = r.choice(
        ["tabular"] * 6 + ["tabular"] * 3 if DASHED else ["tabular"] * 6 + ["tabular*", "tabularx", "tabular" if NARROW else "longtable"]
    )
    kinds = [
        r.choice(
            [
                "int",
                "dec",
                "dec",
                "dec",
                "pm",
                "pct",
                "par",
                "big",
                "sci",
                "lt",
                "range",
                "neg",
                "sign",
                "word",
                "math",
                "star",
                "arrow",
                "frac",
            ]
            + (["sent"] if r.random() < 0.3 else [])
        )
        for _ in range(nc)
    ]
    rules = "book" if book else r.choice(["h1", "all", "box", "cl", "none", "double"])
    groups = r.choice([""] * 5 + ["multi", "multineg", "title", "title2", "blank", "quad", "cline"])
    two = groups in ("multi", "multineg", "blank", "cline")
    bar = rules in ("all", "box", "cl") or r.random() < 0.08
    cols = ["l"] * (2 if two else 1) + ["p{3.2cm}" if q == "sent" else r.choice("cccrl") for q in kinds]
    if env == "tabularx":
        cols[-1] = "X"
    if r.random() < 0.1:
        cols = [c if not c in "lcr" else ">{\\small}" + c for c in cols]
    spec = ("|" if bar else r.choice(["", "", "@{}"])) + ("|" if bar else "").join(cols) + ("|" if bar else r.choice(["", "", "@{}"]))
    n = len(cols)
    H = []
    top, mid, bot = ("\\toprule", "\\midrule", "\\bottomrule") if book else ("\\hline\\hline" if rules == "double" else "\\hline",) * 3
    if rules == "none":
        top = bot = ""
    lead = n - nc
    hb = r.choice([""] * 2 + ["b"])
    hd = lambda t: "\\textbf{%s}" % t if hb else t
    corner = [r.choice(["Mill", "Name", "", "Place"]) for _ in range(lead)] if lead == 1 else ["Valley", "Mill"]
    ht = r.choice(["one"] * 5 + ["two", "two", "tworow", "units", "makecell", "rot", "nested3"])
    hn = [
        r.choice(["Rye", "Oats", "Bran", "Load", "Share", "Time", "Price", "Loss", "Speed", "Depth"])
        + (" " + r.choice(UN) and " (" + r.choice(UN) + ")" if r.random() < 0.25 else "")
        for _ in range(nc)
    ]
    line = lambda c: " & ".join(c) + r.choice(["\\\\", "\\\\", "\\\\ ", "\\\\[2pt]"])
    if ht in ("two", "tworow", "nested3") and nc >= 2:
        sp = []
        i = 0
        while i < nc:
            w = min(r.randint(1, 3), nc - i)
            sp.append(w)
            i += w
        if max(sp) == 1:
            sp = [nc]
        up = []
        dn = []
        c = lead + 1
        cm = []
        mr = ht == "tworow"
        up += ["\\multirow{2}{*}{%s}" % hd(x) if mr and x else (hd(x) if not mr and 0 else "") for x in corner]
        dn += ["" if mr else hd(x) for x in corner]
        i = 0
        for w in sp:
            if w > 1:
                up.append("\\multicolumn{%d}{%s}{%s}" % (w, "c|" if bar else "c", hd(r.choice(A) + " " + r.choice(W))))
                dn += [hd(x) for x in hn[i : i + w]]
                cm.append((c, c + w - 1))
            else:
                up.append("\\multirow{2}{*}{%s}" % hd(hn[i]) if mr else "")
                dn.append("" if mr else hd(hn[i]))
            c += w
            i += w
        H = [
            line(up)
            + (
                "".join(("\\cmidrule(lr){%d-%d}" if book else "\\cline{%d-%d}") % x for x in cm)
                if r.random() < 0.7 or rules == "all"
                else ""
            ),
            line(dn),
        ]
    elif ht == "units":
        H = [line([hd(x) for x in corner + hn]), line([""] * lead + ["(%s)" % r.choice(UN) for _ in range(nc)])]
    elif ht == "makecell":
        H = [line([hd(x) for x in corner] + ["\\makecell{%s\\\\(%s)}" % (hd(x), r.choice(UN)) for x in hn])]
    elif ht == "rot":
        H = [line([hd(x) for x in corner] + ["\\rotatebox{90}{%s}" % hd(x) for x in hn])]
    else:
        H = [line([hd(x) for x in corner + hn])]
    B = []
    gi = 0
    left = 0
    look = r.random() < 0.35
    paint = r.random() < 0.15
    miss = r.random() < 0.15
    mark = r.random() < 0.12
    cite = r.random() < 0.08
    gl = []
    # groups of one size are the most common
    alike = r.choice([0, 0, 2, 3, 4])
    while sum(gl) < nb:
        gl.append(alike or r.randint(1, 4))
    for g in gl:
        gn = name(r)
        if groups in ("title", "title2"):
            B.append(
                (
                    "\\multicolumn{%d}{%s}{\\textit{%s}}" % (n, "|l|" if bar else "l", gn)
                    if groups == "title"
                    else (
                        "\\textit{%s}" % gn + " & " * (n - 1)
                        if r.random() < 0.0
                        else "\\multicolumn{%d}{%s}{%s}" % (n, "|c|" if bar else "c", "\\textbf{%s}" % gn)
                    )
                )
                + "\\\\"
                + (mid if r.random() < 0.4 else "")
            )
        for i in range(g):
            c = []
            if two:
                if groups == "multi":
                    c.append("\\multirow{%d}{*}{%s}" % (g, gn) if i == 0 and g > 1 else gn if i == 0 else "")
                elif groups == "multineg":
                    c.append("\\multirow{%d}{*}{%s}" % (-g, gn) if i == g - 1 and g > 1 else gn if g == 1 else "")
                else:
                    c.append(gn if i == 0 else "")
            nm = name(r) + (" %d" % r.randint(2, 9) if r.random() < 0.3 else "")
            if groups in ("title", "quad") and (groups == "title" and r.random() < 0.7 or groups == "quad" and i):
                nm = "\\quad " + nm
            if mark and r.random() < 0.3:
                nm += "\\textsuperscript{%s}" % r.choice("ab")
            if cite and r.random() < 0.5:
                nm += "~\\cite{a}"
            c.append(nm)
            for q in kinds:
                v = value(r, q)
                if miss and r.random() < 0.2:
                    v = r.choice(["", "--", "---", "n/a", ""])
                if look and v and q != "sent" and r.random() < 0.2:
                    v = r.choice(["\\textbf{%s}", "\\underline{%s}", "{\\bf %s}"]) % v
                if paint and r.random() < 0.2:
                    v = "\\cellcolor{gray!20}" + v
                c.append(v)
            rc = "\\rowcolor{gray!10} " if paint and r.random() < 0.2 and groups not in ("multi", "multineg") else ""
            s = rc + (" & " if r.random() < 0.8 else "\n  & ").join(c) + r.choice(["\\\\", "\\\\", "\\\\", "\\tabularnewline"])
            if rules == "all":
                s += "\\hline" if not two or i == g - 1 else "\\cline{2-%d}" % n
            elif rules == "cl" or groups == "cline":
                s += "\\hline" if i == g - 1 else "\\cline{2-%d}" % n if two else ""
            B.append(s)
        if groups in ("multi", "multineg", "blank") and rules != "all" and r.random() < 0.6 and g is not gl[-1]:
            B[-1] += mid
        elif r.random() < 0.08 and book:
            B[-1] += "\\addlinespace"
    if r.random() < 0.2:
        t = r.choice(["Total", "Mean", "Sum of all"])
        c = (["\\multicolumn{2}{%s}{%s}" % ("|l|" if bar else "l", t)] if two else [t]) + [value(r, "dec") for _ in kinds]
        b = r.random() < 0.4
        if b:
            c = [("\\textbf{%s}" % x if not x.startswith("\\multi") else x) for x in c]
        B[-1] = B[-1] + (mid if not B[-1].endswith((mid, "\\hline")) else "")
        B.append(" & ".join(c) + "\\\\" + ("\\hline" if rules == "all" else ""))
    if B[-1].endswith(mid) and bot and mid:
        B[-1] = B[-1][: -len(mid)]
    cap = "\\caption{%s of the %s, table %d of this paper.}" % (r.choice(["Sacks", "Loads", "Prices"]), r.choice(W), k)
    head = "\n".join(H)
    if env == "longtable":
        return "\\begin{longtable}{%s}\n%s\\\\\n%s\n%s\n%s\n%s\n%s\n\\end{longtable}\n" % (
            spec,
            cap,
            top,
            head,
            mid + ("\\endhead" if r.random() < 0.5 else ""),
            "\n".join(B),
            bot,
        )
    b = {
        "tabular": "{%s}" % spec,
        "tabular*": "{\\textwidth}{%s}" % ("@{\\extracolsep{\\fill}}" + spec),
        "tabularx": "{\\textwidth}{%s}" % spec,
    }[env]
    t = "\\begin{%s}%s\n%s\n%s\n%s\n%s\n%s\n\\end{%s}" % (env, b, top, head, mid, "\n".join(B), bot, env)
    x = r.random()
    if env == "tabular":
        if x < 0.2:
            t = "\\resizebox{\\textwidth}{!}{%s}" % t if x < 0.12 else "\\resizebox{\\linewidth}{!}{%%\n%s\n}" % t
        elif x < 0.26:
            t = "\\scalebox{0.8}{%s}" % t
        elif x < 0.3:
            t = "\\begin{adjustbox}{width=\\textwidth}\n%s\n\\end{adjustbox}" % t
    pre = "\\centering" + r.choice(
        ["", "\\small", "\\setlength{\\tabcolsep}{3pt}", "\\footnotesize", "\\renewcommand{\\arraystretch}{1.2}"]
    )
    o = r.random()
    if o < 0.88:
        return "\\begin{table}[p]%s\n%s\\end{table}\n" % (pre, cap + "\n" + t + "\n" if r.random() < 0.75 else t + "\n" + cap + "\n")
    return "The sacks of table %d stand here.\n\\begin{center}\n%s\n\\end{center}\n" % (k, t)


EXO = len(sys.argv) > 4
for s in range(seed0, seed0 + ndoc):
    r = random.Random(s)
    cls = r.choice(
        ["\\documentclass{article}"] * 3
        + [
            "\\documentclass[journal]{IEEEtran}",
            "\\documentclass[twocolumn]{article}",
            "\\documentclass{elsarticle}",
            "\\documentclass{llncs}",
        ]
    )
    NARROW = "twocolumn" in cls or "IEEE" in cls
    # arydshln breaks tabular*, tabularx and \\columncolor
    DASHED = EXO and r.random() < 0.25
    pk = "\\usepackage[T1]{fontenc}\n\\usepackage[margin=2cm]{geometry}\n" if "IEEE" not in cls else "\\usepackage[T1]{fontenc}\n"
    body = "\\section{Tables}\nWe count the sacks of each mill, and the tables tell of them.\n" + "".join(
        table(r, k + 1) + ("\\clearpage\n" if k % 5 == 4 else "") for k in range(ntab)
    )
    body += "\\begin{thebibliography}{9}\\bibitem{a} A. Miller, Rye, 2029.\\end{thebibliography}\n"
    d = OUT + "f%04d" % s
    os.makedirs(d, exist_ok=True)
    open(d + "/main.tex", "w").write(
        cls
        + "\n"
        + pk
        + "\\usepackage{booktabs,multirow,graphicx,tabularx,longtable,makecell,siunitx,threeparttable,subfig,adjustbox,array}\n"
        + ("\\usepackage{arydshln}\n" if DASHED else "")
        + "\\usepackage[table]{xcolor}\n\\usepackage{amsmath,amssymb}\n\\begin{document}\n\\title{Tables by chance}\\author{Ada Example}\\maketitle\n"
        + body
        + "\\end{document}\n"
    )
