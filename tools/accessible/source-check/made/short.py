"""made/short.py OUT SEED DOCUMENTS: short papers by chance, most without headings, their tables, lists and
notes right behind the title."""

import random, sys, os

OUT = sys.argv[1] + "/"
seed0, ndoc = int(sys.argv[2]), int(sys.argv[3])
W = "mill river stone wheel barn field cart sack flour bread oak elm gate road hill vale farm yard horse rope lamp well tower bridge meadow".split()
A = "Upper Lower Old New Red Blue North South East West Long Short Dry Wet First Second Third".split()
used = set()


def uniq(r):
    while True:
        w = "".join(r.choice("bcdfghklmnprstvwz") + r.choice("aeiou") for _ in range(3)) + "n"
        if w not in used:
            used.add(w)
            return w


for s in range(seed0, seed0 + ndoc):
    r = random.Random(s)
    used.clear()
    sent = lambda: r.choice(
        [
            "The %s stands by the %s and %s is closed in winter.",
            "In May the %s asks for the %s, as %s says.",
            "Of the %s and the %s only %s stays dry.",
        ]
    ) % (r.choice(W), r.choice(W), uniq(r))
    para = lambda: " ".join(sent() for _ in range(r.randint(1, 4)))
    d2 = lambda: "%.1f" % (r.random() * r.choice([1, 10, 100]))
    name = lambda: r.choice(A) + " " + r.choice(W)

    def tab(fl=False):
        nc = r.randint(1, 4)
        T, M, B = ("\\toprule", "\\midrule", "\\bottomrule") if r.random() < 0.4 else r.choice([("\\hline",) * 3, ("", "\\hline", "")])
        word = r.random() < 0.25
        val = lambda: r.choice(["grinds rye", "sells flour", "stands still", "is closed"]) if word else d2()
        H = r.sample(["Rye", "Oats", "Bran", "Load", "Share", "Time", "Price"], nc)
        bar = r.random() < 0.3
        t = "\\begin{tabular}{%s}\n%s\nMill & %s\\\\%s\n%s\n%s\\end{tabular}" % (
            "|".join([""] + ["l"] + ["c"] * nc + [""]) if bar else "l" + "c" * nc,
            T,
            " & ".join(H),
            M,
            "\n".join(" & ".join([name()] + [val() for _ in range(nc)]) + "\\\\" for _ in range(r.randint(2, 6))),
            B,
        )
        k = r.random()
        if k < 0.3:
            return "\\begin{center}\n%s\n\\end{center}\n" % t
        if k < 0.5:
            return "\\begin{table}[h]\\centering\n\\caption{%s}\n%s\\end{table}\n" % (sent(), t)
        if k < 0.6:
            return sent() + "\n" + t + "\n"
        return t + "\n"

    def lst():
        e = r.choice(["itemize", "enumerate", "description"])
        return "\\begin{%s}\n%s\\end{%s}\n" % (
            e,
            "".join("\\item%s %s\n" % ("[%s]" % name() if e == "description" else "", sent()) for _ in range(r.randint(2, 5))),
            e,
        )

    parts = []
    for _ in range(r.randint(3, 8)):
        k = r.choice("pppttlnefq")
        parts.append(
            para()
            if k == "p"
            else (
                tab()
                if k == "t"
                else (
                    lst()
                    if k == "l"
                    else (
                        "%s\\footnote{%s} %s" % (sent(), sent(), sent())
                        if k == "n"
                        else (
                            "%s\n\\[ a_{%d} = b + %d \\]\n%s" % (sent(), r.randint(1, 9), r.randint(2, 9), sent())
                            if k == "e"
                            else (
                                "\\begin{figure}[h]\\centering\\rule{2cm}{1cm}\\caption{%s}\\end{figure}" % sent()
                                if k == "f"
                                else "\\begin{quote}%s\\end{quote}" % sent()
                            )
                        )
                    )
                )
            )
        )
    au = r.choice(
        [
            "Ada Example",
            "Ada Example\\\\School of Mill",
            "Ada Example \\and Bert Baker",
            "Ada Example\\thanks{%s}" % sent(),
            "\\begin{tabular}{cc}Ada Example & Bert Baker\\\\School of Mill & Bakers College\\end{tabular}",
            "",
        ]
    )
    k = r.random()
    cls = r.choice(["article"] * 4 + ["amsart", "report", "llncs", "[11pt,a4paper]article"])
    if ("\\begin{tab" in au and cls in ("amsart", "llncs")) or ("\\thanks" in au and cls == "amsart"):
        au = "Ada Example"
    head = (
        "\\title{The %s of the %s}\\author{%s}%s\\begin{document}\\maketitle\n"
        % (r.choice(W), r.choice(W), au, r.choice(["", "\\date{}", "\\date{May 2029}"]))
        if k < 0.65
        else (
            "\\begin{document}\n\\begin{center}{\\Large\\bfseries The %s of the %s}\\\\[1ex] Ada Example, May 2029\\end{center}\n\n"
            % (r.choice(W), r.choice(W))
            if k < 0.85
            else "\\begin{document}\n"
        )
    )
    if r.random() < 0.2 and k < 0.65:
        head += "\\begin{abstract}%s\\end{abstract}\n" % para()
    if r.random() < 0.3 and len(parts) > 3:
        parts.insert(r.randint(2, len(parts)), "\\section%s{Of the %s}" % (r.choice(["", "*"]), r.choice(W)))
    o, c = ("[11pt,a4paper]", "article") if cls[0] == "[" else ("", cls)
    d = OUT + "h%04d" % s
    os.makedirs(d, exist_ok=True)
    open(d + "/main.tex", "w").write(
        "\\documentclass%s{%s}\n\\usepackage[T1]{fontenc}\n\\usepackage{booktabs,graphicx,amsmath}\n" % (o, c)
        + head
        + "\n\n".join(parts)
        + "\n\\end{document}\n"
    )
