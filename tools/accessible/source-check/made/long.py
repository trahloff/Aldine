"""made/long.py OUT SEED DOCUMENTS: tables by chance over several pages, turned, of tabularray and nicematrix,
with lists, pictures and paragraphs in cells."""

import random, sys, os

OUT = sys.argv[1] + "/"
seed0, ndoc, ntab = int(sys.argv[2]), int(sys.argv[3]), 9
W = "mill river stone wheel barn field cart sack flour bread oak elm gate road hill vale farm yard horse rope lamp well tower bridge meadow".split()
A = "Upper Lower Old New Red Blue North South East West Long Short Dry Wet First Second Third".split()
KINDS = "pages pages twoheads foot turned landscape super tblr tblr tblrspan tblrlong nice niceblock dcol tabulary star wrap items picture diag hhline text text inlist long2 ragged capbelow twocaps groupspages headhead empties signs yesno nohead numnames morehead arraycol".split()


def one(r, k, two):
    f = r.choice(KINDS)
    n = lambda a=1, b=999: "%d" % r.randint(a, b)
    d = lambda: "%.2f" % (r.random() * r.choice([1, 10, 100]))
    name = lambda: r.choice(A) + " " + r.choice(W)
    nb = r.randint(3, 8)
    nc = r.randint(2, 4)
    H = ["Rye", "Oats", "Bran", "Load", "Share", "Time", "Price"]
    r.shuffle(H)
    T, M, B = ("\\toprule", "\\midrule", "\\bottomrule") if r.random() < 0.6 else ("\\hline",) * 3
    rows = lambda m, c: [" & ".join([name() + " " + n(1, 99)] + [d() for _ in range(c)]) + "\\\\" for _ in range(m)]
    cap = "\\caption{%s of the %s, table %d of this paper.}" % (r.choice(["Sacks", "Loads"]), r.choice(W), k)
    h = "Mill & " + " & ".join(H[:nc]) + "\\\\"
    tab = lambda sp, l, e="tabular", a="": "\\begin{%s}%s{%s}\n%s\n\\end{%s}\n" % (e, a, sp, "\n".join(l), e)
    fl = lambda t, e="table": "\\begin{%s}[p]\\centering\n%s\\end{%s}\n" % (e, cap + "\n" + t if r.random() < 0.7 else t + cap + "\n", e)
    c = "l" + "c" * nc
    sent = lambda: r.choice(
        [
            "The %s stands by the %s and is closed in winter, when nobody comes.",
            "A %s for the %s, which the miller keeps dry.",
            "Sold to the %s in May; the %s stays.",
        ]
    ) % (r.choice(W), r.choice(W))
    if two and f in ("twoheads", "pages", "foot", "landscape", "tblrlong", "super", "groupspages", "turned"):
        f = "star"
    if f == "pages":
        return tab(
            c,
            [cap + "\\\\", T, h, M, "\\endfirsthead"]
            + (["\\multicolumn{%d}{l}{Table \\thetable\\ (continued)}\\\\" % (nc + 1)] if r.random() < 0.6 else [])
            + [T, h, M, "\\endhead"]
            + (
                ["\\midrule\\multicolumn{%d}{r}{Continued on the next page}\\\\" % (nc + 1), "\\endfoot", B, "\\endlastfoot"]
                if r.random() < 0.6
                else []
            )
            + rows(r.randint(50, 110), nc),
            "longtable",
        )
    if f == "twoheads":
        part = r.choice(["", "\\cmidrule(lr){2-3}\\cmidrule(lr){4-5}"])
        head = [
            T,
            " & \\multicolumn{2}{c}{%s} & \\multicolumn{2}{c}{%s}\\\\" % (name(), name()) + part,
            "Mill & %s & %s & %s & %s\\\\" % tuple(H[:4]),
            M,
        ]
        again = ["\\multicolumn{5}{c}{\\tablename~\\thetable{} (continued)}\\\\"] if r.random() < 0.7 else []
        foot = ["\\midrule\\multicolumn{5}{r}{Continued on next page}\\\\", "\\endfoot", B, "\\endlastfoot"] if r.random() < 0.7 else []
        return tab(
            "lcccc",
            [cap + "\\\\"] + head + ["\\endfirsthead"] + again + head + ["\\endhead"] + foot + rows(r.randint(50, 90), 4),
            "longtable",
        )
    if f == "foot":
        return tab(c, [cap + "\\\\", T, h, M, "\\endhead", B, "\\endfoot"] + rows(r.randint(40, 70), nc), "longtable")
    if f == "groupspages":
        l = []
        for g in range(r.randint(5, 9)):
            m = r.randint(3, 14)
            x = rows(m, nc)
            l += [("\\multirow{%d}{*}{%s}" % (m, name()) if not i else "") + " & " + y for i, y in enumerate(x)] + [M]
        return tab("l" + c, [cap + "\\\\", T, "Valley & " + h, M, "\\endhead"] + l[:-1] + [B], "longtable")
    if f == "turned":
        return fl(tab(c, [T, h, M] + rows(nb, nc) + [B]), "sidewaystable")
    if f == "landscape":
        return (
            "\\begin{landscape}\n"
            + tab(c, [cap + "\\\\", T, h, M, "\\endhead"] + rows(r.randint(8, 40), nc) + [B], "longtable")
            + "\\end{landscape}\n"
        )
    if f == "super":
        return (
            "\\begin{center}\\tablehead{%s}\\tabletail{%s}\n" % (T + " " + h + M, B)
            + tab(c, rows(r.randint(8, 70), nc), "supertabular")
            + "\\end{center}\n"
        )
    if f == "tblr":
        o = r.choice(
            [
                "colspec={%s},hlines,vlines" % c,
                "colspec={%s},hline{1,Z}={1pt},hline{2}={.5pt}" % c,
                "colspec={%s},row{1}={font=\\bfseries}" % c,
                "colspec={%s},row{odd}={gray9}" % c,
            ]
        )
        return fl(tab(o, ([h] if "hline" in o else ["\\hline", h, "\\hline"]) + rows(nb, nc), "tblr"))
    if f == "tblrspan":
        x = rows(4, nc)
        x = ["\\SetCell[r=2]{l} %s & " % name() + x[0], " & " + x[1], "\\SetCell[r=2]{l} %s & " % name() + x[2], " & " + x[3]]
        return fl(
            tab(
                "colspec={l%s},hlines" % c,
                ["Valley & Mill & \\SetCell[c=%d]{c} %s" % (nc, name()) + " &" * (nc - 1) + "\\\\", " & & " + " & ".join(H[:nc]) + "\\\\"]
                + x,
                "tblr",
            )
        )
    if f == "tblrlong":
        return (
            "\\begin{longtblr}[caption={Sacks of the %s, table %d of this paper.}]{colspec={%s},rowhead=1,hlines}\n%s\n\\end{longtblr}\n"
            % (r.choice(W), k, c, "\n".join([h] + rows(r.randint(8, 60), nc)))
        )
    if f == "nice":
        return fl(tab(c, [T, h, M] + rows(nb, nc) + [B], "NiceTabular"))
    if f == "niceblock":
        x = rows(4, nc)
        x = ["\\Block{2-1}{%s} & " % name() + x[0], " & " + x[1] + M, "\\Block{2-1}{%s} & " % name() + x[2], " & " + x[3]]
        return fl(tab("l" + c, [T, "Valley & " + h, M] + x + [B], "NiceTabular"))
    if f == "dcol":
        return fl(
            tab(
                "l" + "D{.}{.}{-1}" * nc,
                [T, "Mill & " + " & ".join("\\multicolumn{1}{c}{%s}" % q for q in H[:nc]) + "\\\\", M]
                + [
                    " & ".join([name()] + [r.choice([d(), "-" + d(), d() + "^{**}", d() + "^{*}"]) for _ in range(nc)]) + "\\\\"
                    for _ in range(nb)
                ]
                + [B],
            )
        )
    if f == "tabulary":
        return fl(
            tab(
                "L" * (nc + 1),
                [T, h, M] + [" & ".join([name()] + [r.choice([d(), sent()]) for _ in range(nc)]) + "\\\\" for _ in range(nb)] + [B],
                "tabulary",
                "{\\linewidth}",
            )
        )
    if f == "star":
        nc = 6 if r.random() < 0.5 else nc
        c = "l" + "c" * nc
        h = "Mill & " + " & ".join(H[:nc]) + "\\\\"
        return fl(tab(c, [T, h, M] + rows(nb, nc) + [B]), "table*")
    if f == "wrap":
        return "\\begin{wraptable}{r}{%s}\\centering\n%s\n%s\\end{wraptable}\n%s\n\n" % (
            ".5\\linewidth",
            cap,
            tab("lcc", [T, "Mill & %s & %s\\\\" % tuple(H[:2]), M] + rows(4, 2) + [B]),
            " ".join(sent() for _ in range(22)),
        )
    if f == "items":
        it = lambda: "\\begin{itemize}" + "".join("\\item " + sent() for _ in range(r.randint(1, 3))) + "\\end{itemize}"
        return fl(
            tab(
                "lp{5cm}c",
                [T, "Mill & Use & Rye\\\\", M]
                + [name() + " & " + (it() if r.random() < 0.6 else sent()) + " & " + d() + "\\\\" + M for _ in range(3)][:-1]
                + [name() + " & " + sent() + " & " + d() + "\\\\", B],
            )
        )
    if f == "picture":
        return fl(
            tab(
                "lcc",
                [T, "Mill & Sketch & Rye\\\\", M]
                + [
                    name() + " & \\begin{tikzpicture}\\draw (0,0) rectangle (1,.%d);\\end{tikzpicture} & " % r.randint(2, 6) + d() + "\\\\"
                    for _ in range(nb)
                ]
                + [B],
            )
        )
    if f == "diag":
        return fl(
            tab(
                "|l|" + "c|" * nc,
                ["\\hline", "\\diagbox{Mill}{Grain} & " + " & ".join(H[:nc]) + "\\\\\\hline"] + [x + "\\hline" for x in rows(nb, nc)],
            )
        )
    if f == "hhline":
        return fl(
            tab(
                "|l|" + "c|" * nc,
                ["\\hhline{|*{%d}{-|}}" % (nc + 1), h, "\\hhline{|=|%s}" % ("=|" * nc)]
                + [x + "\\hhline{|*{%d}{-|}}" % (nc + 1) for x in rows(nb, nc)],
            )
        )
    if f == "text":
        q = r.randint(2, 3)
        w = "%.2f\\linewidth" % (0.8 / (q + 1))
        return fl(
            tab(
                ("p{%s}" % w) * (q + 1),
                [T, " & ".join(["Mill"] + ["Use", "Fault", "Price in words"][:q]) + "\\\\", M]
                + [
                    " & ".join([name()] + [r.choice([sent(), sent(), name(), ""]) for _ in range(q)])
                    + "\\\\"
                    + r.choice(["", "\\addlinespace" if M == "\\midrule" else "\\hline"])
                    for _ in range(nb)
                ]
                + [B],
            )
        )
    if f == "inlist":
        return "\\begin{enumerate}\\item %s\n\\item The sacks stand here:\n\n%s\n\\item %s\\end{enumerate}\n" % (
            sent(),
            tab(c, [T, h, M] + rows(3, nc) + [B]),
            sent(),
        )
    if f == "long2":
        return fl(
            tab(
                "p{.4\\linewidth}" * 2,
                [T, "For & Against\\\\", M]
                + [
                    " ".join(sent() for _ in range(r.randint(1, 4))) + " & " + " ".join(sent() for _ in range(r.randint(1, 4))) + "\\\\" + M
                    for _ in range(2)
                ]
                + [sent() + " & " + sent() + "\\\\", B],
            )
        )
    if f == "ragged":
        w = ">{\\raggedright\\arraybackslash}p{2.2cm}"
        return fl(
            tab(
                "l" + w * 2 + "r",
                [T, "Mill & Owner and place & Grain ground here & Rye\\\\", M]
                + [" & ".join([name(), name() + ", " + name() + " and " + name(), sent(), d()]) + "\\\\" for _ in range(nb)]
                + [B],
            )
        )
    if f == "capbelow":
        return "\\begin{table}[p]\\centering\n%s\\caption{Loads of the %s, table %d of this paper.}\\end{table}\n" % (
            tab(c, [T, h, M] + rows(nb, nc) + [B]),
            r.choice(W),
            k,
        )
    if f == "twocaps":
        return "\\begin{table}[p]\\centering\n%s\n%s\\bigskip\n%s\n%s\\end{table}\n" % (
            cap,
            tab(c, [T, h, M] + rows(3, nc) + [B]),
            cap.replace("table", "second table"),
            tab(c, [T, h, M] + rows(3, nc) + [B]),
        )
    if f == "headhead":
        return fl(
            tab(
                "ll" + "c" * 4,
                [
                    T,
                    "\\multirow{3}{*}{Valley} & \\multirow{3}{*}{Mill} & \\multicolumn{4}{c}{%s}\\\\\\cline{3-6}" % name(),
                    " & & \\multicolumn{2}{c}{%s} & \\multicolumn{2}{c}{%s}\\\\\\cline{3-4}\\cline{5-6}" % (name(), name()),
                    " & & %s & %s & %s & %s\\\\" % tuple(H[:4]),
                    M,
                ]
                + [name() + " & " + x for x in rows(nb, 4)]
                + [B],
            )
        )
    if f == "empties":
        return fl(
            tab(
                c,
                [T, h, M]
                + [" & ".join([name()] + [d() if r.random() < 0.45 else "" for _ in range(nc)]) + "\\\\" for _ in range(nb)]
                + [B],
            )
        )
    if f == "signs":
        return fl(
            tab(
                c,
                [T, h, M]
                + [
                    " & ".join(
                        [name()]
                        + [r.choice(["$\\checkmark$", "$\\times$", "$\\bullet$", "$\\circ$", "+", "$-$", "$+$", "++"]) for _ in range(nc)]
                    )
                    + "\\\\"
                    for _ in range(nb)
                ]
                + [B],
            )
        )
    if f == "yesno":
        return fl(
            tab(
                c,
                [T, h, M]
                + [" & ".join([name()] + [r.choice(["yes", "no", "partly"]) for _ in range(nc)]) + "\\\\" for _ in range(nb)]
                + [B],
            )
        )
    if f == "nohead":
        return fl(
            tab("ll", [T] + [name() + r.choice([":", ""]) + " & " + r.choice([sent(), d(), name()]) + "\\\\" for _ in range(nb)] + [B])
        )
    if f == "numnames":
        return fl(
            tab(
                "r|" + "c" * nc,
                ["$n$ & " + " & ".join(H[:nc]) + "\\\\\\hline"]
                + ["%d & " % (2**i) + " & ".join(d() for _ in range(nc)) + "\\\\" for i in range(nb)],
            )
        )
    if f == "morehead":
        return fl(
            tab(
                c,
                [
                    T,
                    "Mill & \\multicolumn{%d}{c}{Sacks of}\\\\" % nc,
                    " & " + " & ".join(H[:nc]) + "\\\\",
                    " & " + " & ".join("(%s)" % r.choice(["kg", "m", "s", "EUR"]) for _ in range(nc)) + "\\\\",
                    M,
                ]
                + rows(nb, nc)
                + [B],
            )
        )
    if f == "arraycol":
        return fl(
            tab(
                ">{$}l<{$}" + "c" * nc,
                [T, "\\multicolumn{1}{l}{Rate} & " + " & ".join(H[:nc]) + "\\\\", M]
                + ["%s_{%d} & " % (r.choice(["\\alpha", "k", "x"]), i) + " & ".join(d() for _ in range(nc)) + "\\\\" for i in range(nb)]
                + [B],
            )
        )


for s in range(seed0, seed0 + ndoc):
    r = random.Random(s)
    two = r.random() < 0.3
    cls = (
        "\\documentclass[twocolumn]{article}"
        if two
        else r.choice(["\\documentclass{article}", "\\documentclass{article}", "\\documentclass{amsart}", "\\documentclass{report}"])
    )
    t = [one(r, k + 1, two) for k in range(ntab)]
    body = "".join(
        x + ("\\clearpage\n" if k % 4 == 3 else "The sacks of part %d are counted here, and the miller keeps the book.\n\n" % k)
        for k, x in enumerate(t)
    )
    d = OUT + "g%04d" % s
    os.makedirs(d, exist_ok=True)
    nice = "\\usepackage{nicematrix}\n" if "NiceTabular" in body else ""
    open(d + "/main.tex", "w").write(
        cls
        + "\n\\usepackage[T1]{fontenc}\n\\usepackage[margin=2cm]{geometry}\n\\usepackage{amsmath,amssymb,booktabs,multirow,graphicx,tabularx,longtable,makecell,array,dcolumn,tabulary,wrapfig,rotating,pdflscape,supertabular,hhline,diagbox,tikz}\n\\usepackage[table]{xcolor}\n\\usepackage{tabularray}\n"
        + nice
        + "\\begin{document}\n\\title{Tables by chance}\\author{Ada Example}\\maketitle\n\\section{Tables}\nWe count the sacks of each mill, and the tables tell of them.\n\n"
        + body
        + "\\end{document}\n"
    )
