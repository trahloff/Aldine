"""made/text.py OUT SEED DOCUMENTS: lists in lists, footnotes and captions by chance; each sentence has a
word of its own."""

import random, sys, os

OUT = sys.argv[1] + "/"
seed0, nd = int(sys.argv[2]), int(sys.argv[3])
W = "mill river stone wheel barn field cart sack flour bread oak elm gate road hill vale farm yard horse rope lamp well tower bridge meadow".split()


class G:
    def __init__(s, r):
        s.r = r
        s.n = 0

    def sen(s, short=False):
        s.n += 1
        r = s.r
        a, b, c = r.sample(W, 3)
        t = [
            "The %s by the %s is number %s and stands dry." % (a, b, s.num()),
            "Of the %s in case %s the miller says little, for the %s is old." % (a, s.num(), b),
            "Case %s asks for a %s, a %s and one more %s." % (s.num(), a, b, c),
        ]
        return r.choice(t)

    def num(s):
        # a word for each sentence, letters only, so that none is like another
        x = ""
        n = s.n * 7919 % 17576
        for _ in range(3):
            x += "bcdfghklmnprstvwz"[n % 17] + "aeiou"[n % 5]
            n //= 17
        return x + "n"

    def note(s):
        r = s.r
        return "\\footnote{%s%s}" % (s.sen(), r.choice(["", "", " " + s.sen(), "\n\n" + s.sen(), " See $x_1$.", "~\\cite{a}"]))

    def text(s, k=None):
        r = s.r
        o = []
        for _ in range(k or r.randint(1, 3)):
            t = s.sen()
            if r.random() < 0.12:
                t = t[:-1] + r.choice([s.note() + ".", "." + s.note()])
            if r.random() < 0.1:
                t += " We set $a_{%d} = b$." % r.randint(1, 9)
            o.append(t)
        return " ".join(o)

    def lst(s, d=0):
        r = s.r
        e = r.choice(["itemize", "itemize", "enumerate", "enumerate", "description"])
        opt = ""
        if e == "enumerate":
            opt = r.choice(
                [
                    "",
                    "",
                    "[label=(\\roman*)]",
                    "[label=\\alph*)]",
                    "[label=\\textbf{Step \\arabic*:}]",
                    "[nosep]",
                    "[leftmargin=*]",
                    "[label=R\\arabic*.]",
                ]
            )
        if e == "itemize":
            opt = r.choice(["", "", "[nosep]", "[label=--]", "[leftmargin=1em]", "[label=$\\star$]", "[noitemsep,topsep=0pt]"])
        o = ["\\begin{%s}%s" % (e, opt)]
        for i in range(r.randint(2, 5)):
            lab = (
                "[%s]" % r.choice(["The " + r.choice(W), "%s:" % r.choice(W).title(), "%s %d." % (r.choice(W).title(), i)])
                if e == "description"
                else r.choice([""] * 12 + ["[$\\circ$]"])
            )
            t = "\\item%s %s" % (lab, s.text(r.choice([1, 1, 2])))
            if r.random() < 0.15:
                t = "\\item%s \\textbf{%s} %s" % (lab, r.choice(["Rye.", "The corn.", "First of all:"]), s.text(1))
            x = r.random()
            if x < 0.12:
                t += "\n\\[ a_{%d} + b = c \\]\n%s" % (i, s.text(1))
            elif x < 0.24:
                t += "\n\n" + s.text(1)
            elif x < 0.42 and d < 2:
                t += "\n" + s.lst(d + 1) + (("\n" + s.text(1)) if r.random() < 0.3 else "")
            elif x < 0.46:
                t += "\n\\begin{center}\\begin{tabular}{ll}\\hline Mill & Sacks\\\\\\hline Old & 4\\\\ New & 5\\\\\\hline\\end{tabular}\\end{center}"
            elif x < 0.5:
                t += "\n\\begin{quote}%s\\end{quote}" % s.text(1)
            o.append(t)
        return "\n".join(o + ["\\end{%s}" % e])

    def flt(s):
        r = s.r
        c = lambda: r.choice(
            [
                "\\caption{%s}",
                "\\caption{%s}",
                "\\caption[Short]{%s}",
                "\\caption{\\small %s}",
                "\\caption{\\textbf{%s}" % "Sacks." + " %s}",
            ]
        ) % s.text(r.randint(1, 3)).replace("\\footnote", "\\emph").replace("\n\n", " ")
        x = r.random()
        pic = "\\includegraphics[width=2cm]{example-image-a}"
        if x < 0.45:
            return "\\begin{figure}%s\\centering%s\n%s\\end{figure}" % (r.choice(["", "[t]", "[h]", "[b]"]), pic, c())
        if x < 0.6:
            return (
                "\\begin{figure}[t]\\centering\\begin{subfigure}{.4\\textwidth}\\centering%s\\caption{%s}\\end{subfigure}\\begin{subfigure}{.4\\textwidth}\\centering%s\\caption{%s}\\end{subfigure}\n%s\\end{figure}"
                % (pic, s.sen(), pic, s.sen(), c())
            )
        if x < 0.85:
            return (
                "\\begin{table}%s\\centering%s\n\\begin{tabular}{ll}\\hline Mill & Sacks\\\\\\hline Old & %d\\\\ New & 5\\\\\\hline\\end{tabular}\\end{table}"
                % (r.choice(["", "[t]", "[h]"]), c(), r.randint(1, 99))
            )
        return "\\begin{center}%s\n\\captionof{figure}{%s}\\end{center}" % (pic, s.sen())


for s in range(seed0, seed0 + nd):
    r = random.Random(s)
    g = G(r)
    cls = r.choice(
        [
            "\\documentclass{article}",
            "\\documentclass[twocolumn]{article}",
            "\\documentclass[journal]{IEEEtran}",
            "\\documentclass{elsarticle}",
            "\\documentclass{llncs}",
            "\\documentclass[11pt]{report}",
            "\\documentclass{scrartcl}",
            "\\documentclass{amsart}",
        ]
    )
    b = []
    for i in range(6):
        b.append(("\\chapter" if "report" in cls and i % 3 == 0 else "\\section") + "{The %s of the %s}" % tuple(r.sample(W, 2)))
        for _ in range(r.randint(3, 6)):
            b.append(r.choice([g.text, g.text, g.lst, g.lst, g.flt])())
    pk = "\\usepackage[T1]{fontenc}\\usepackage{graphicx,enumitem,amsmath,caption,subcaption}" + r.choice(
        ["", "\\usepackage{hyperref}", "\\usepackage[hidelinks]{hyperref}", "\\usepackage{parskip}"]
    )
    if "llncs" in cls or "IEEE" in cls:
        pk = pk.replace(",caption,subcaption", ",subcaption")
    d = OUT + "t%04d" % s
    os.makedirs(d, exist_ok=True)
    open(d + "/main.tex", "w").write(
        cls
        + "\n"
        + pk
        + "\n\\begin{document}\n\\title{Lists by chance}\\author{Ada Example}\\maketitle\n"
        + "\n\n".join(b)
        + "\n\\begin{thebibliography}{9}\\bibitem{a} A. Miller, Rye, 2029.\\end{thebibliography}\n\\end{document}\n"
    )
