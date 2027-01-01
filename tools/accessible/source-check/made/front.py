"""made/front.py OUT SEED DOCUMENTS [hand]: title pages by chance in the ways of many classes, or with hand set by
hand; truth.json beside each says who is where."""

import random, sys, os, json

OUT = sys.argv[1] + "/"
seed0, nd = int(sys.argv[2]), int(sys.argv[3])
HAND = len(sys.argv) > 4
W = "mill river stone wheel barn field cart sack flour bread oak elm gate road hill vale farm yard horse rope lamp well tower bridge meadow".split()
FN = "Ada Bert Cara Dora Emil Fritz Greta Hugo Ida Jonas Klara Ludwig Mara Nils Olga Paul".split()
STY = "article articleand authblk authblk inst amsart elsnum elsnum elsplain ieeeconf ieeeand ieeejour llncs llncs revtex revtexsup revtexsup acmart acmart scrartcl thanksall handmarks handmarks handtab mnras".split()


def by_class(s):
    r = random.Random(s)
    used = set()

    def u(cap=False):
        while True:
            w = "".join(r.choice("bcdfghklmnprstvwz") + r.choice("aeiou") for _ in range(3)) + "n"
            if w not in used:
                used.add(w)
                return w.title() if cap else w

    sen = lambda: r.choice(
        [
            "The %s stands by the %s and %s is closed.",
            "In May the %s asks for the %s, as %s says.",
            "Of the %s and the %s only %s stays dry.",
        ]
    ) % (r.choice(W), r.choice(W), u())
    st = r.choice(STY)
    na = r.choice([1, 1, 2, 2, 3, 3, 4, 5, 7])
    np = min(r.choice([1, 1, 2, 2, 3, 4]), na + 1)
    kind = lambda: r.choice(["School of %s", "Department of %s", "University of %s", "Institute for %s Research", "%s Laboratory"]) % u(
        True
    )
    places = [
        {
            "t": kind()
            + (
                ", " + r.choice(["Lower City", "Hill Road 4", "12345 Vale"]) + ", " + r.choice(["Norland", "Germany", "France", "USA"])
                if r.random() < 0.7
                else ""
            ),
            "parts": 1,
        }
        for _ in range(np)
    ]
    A = []
    for i in range(na):
        p = sorted(r.sample(range(np), min(np, r.choice([1, 1, 1, 2]))))
        nm = r.choice(FN) + " " + (r.choice("ABCDE") + ". " if r.random() < 0.25 else "") + u(True)
        A.append(
            {
                "n": nm,
                "p": p,
                "m": nm.split()[-1].lower() + "@" + r.choice(["mill", "farm", "barn"]) + ".example.org" if r.random() < 0.5 else None,
                "note": None,
                "star": False,
            }
        )
    for k in range(np):
        if not any(k in a["p"] for a in A):
            A[r.randrange(na)]["p"].append(k)
    for a in A:
        a["p"].sort()
    if st in ("inst", "authblk", "elsnum", "llncs", "handmarks", "revtexsup"):
        # numbers by their first use
        o = []
        for a in A:
            o += [k for k in a["p"] if k not in o]
        places = [places[k] for k in o]
        for a in A:
            a["p"] = sorted(o.index(k) for k in a["p"])
    if r.random() < 0.4:
        A[r.randrange(na)]["note"] = r.choice(["Corresponding author. ", "Supported by a grant. ", "Now at the mill. "]) + sen()
    eq = na > 1 and r.random() < 0.2
    ti = "%s %s of the %s and the %s" % (r.choice(["On", "Of"]), "the " + r.choice(W), r.choice(W), u())
    abst = " ".join(sen() for _ in range(r.randint(2, 5)))
    kw = [r.choice(W) + " " + u() for _ in range(r.randint(3, 5))] if r.random() < 0.7 else []
    math = r.random() < 0.2
    if math:
        abst += " We find $x = %d$." % r.randint(2, 9)
    pre = []
    o = []
    cls = "article"
    P = lambda a: [places[k]["t"] for k in a["p"]]
    nt = lambda a, c="\\thanks": c + "{%s}" % a["note"] if a["note"] else ""
    absx = "\\begin{abstract}\n%s\n\\end{abstract}\n" % abst
    kwx = ""
    if kw:
        kwx = r.choice(
            [
                "\\noindent\\textbf{Keywords:} %s\n",
                "\\textbf{\\textit{Keywords---}}%s\n",
                "\\paragraph{Keywords} %s\n",
                "{\\bf Key words:} %s\n",
                "\\noindent\\emph{Keywords}: %s\n",
            ]
        ) % r.choice([", ", "; ", " $\\cdot$ "]).join(kw)
    front = ""
    if st in ("article", "scrartcl"):
        cls = st
        front = (
            "\\title{%s}\\author{%s}\\maketitle\n"
            % (
                ti,
                "\\and ".join(
                    a["n"] + nt(a) + "".join("\\\\" + x for x in P(a)) + ("\\\\ \\texttt{%s}" % a["m"] if a["m"] else "") for a in A
                ),
            )
            + absx
            + kwx
        )
    elif st == "articleand":
        for a in A:
            a["p"] = [0]
        places = places[:1]
        cls = r.choice(["article", "[twocolumn]article"])
        front = (
            "\\title{%s}\\author{%s\\\\%s}\\date{}\\maketitle\n" % (ti, ", ".join(a["n"] + nt(a) for a in A), places[0]["t"]) + absx + kwx
        )
        for a in A:
            a["m"] = None
    elif st == "authblk":
        pre.append("\\usepackage{authblk}" + r.choice(["", "\\renewcommand\\Affilfont{\\small}", "\\renewcommand\\Authfont{\\bfseries}"]))
        front = (
            "\\title{%s}\n" % ti
            + "\n".join("\\author[%s]{%s%s}" % (",".join(str(k + 1) for k in a["p"]), a["n"], nt(a)) for a in A)
            + "\n"
            + "\n".join("\\affil[%d]{%s}" % (i + 1, p["t"]) for i, p in enumerate(places))
            + "\n\\maketitle\n"
            + absx
            + kwx
        )
        for a in A:
            a["m"] = None
    elif st in ("inst", "handmarks", "handtab"):
        sg = r.choice(["$^{%s}$", "\\textsuperscript{%s}", "$^{\\text{%s}}$", "\\textsuperscript{\\rm %s}"])
        L = r.choice([lambda k: str(k + 1), lambda k: str(k + 1), lambda k: "abcdefg"[k]])
        for a in A:
            a["star"] = bool(a["note"]) and st != "inst"
        pl = "\\\\\n".join(sg % L(i) + r.choice(["", " "]) + p["t"] for i, p in enumerate(places))
        star = [a for a in A if a["star"]]
        for a in A:
            a["m"] = None
        stx = "\\\\\n" + sg % "*" + star[0]["note"] if star else ""
        nm = r.choice([", ", " \\quad ", " and ", " \\qquad "]) if na < 4 else ", "
        au = nm.join(
            a["n"] + sg % (",".join([L(k) for k in a["p"]] + (["*"] if a["star"] else []))) + (nt(a) if a["note"] and not a["star"] else "")
            for a in A
        )
        if st == "handmarks":
            front = "\\title{%s}\\author{%s\\\\\n%s%s}\\date{}\\maketitle\n" % (ti, au, pl, stx) + absx + kwx
        elif st == "handtab":
            front = (
                "\\begin{center}\n{\\LARGE\\bfseries %s\\par}\\vspace{1em}\n%s\\\\[1ex]\n{\\small %s%s}\\end{center}\n" % (ti, au, pl, stx)
                + absx
                + kwx
            )
        else:
            front = "\\title{%s}\\author{%s\\\\[1ex]{\\small %s}}\\maketitle\n" % (ti, au, pl) + absx + kwx
    elif st == "thanksall":
        front = (
            "\\title{%s}\\author{%s}\\maketitle\n"
            % (ti, " \\and ".join(a["n"] + "\\thanks{%s.%s}" % ("; ".join(P(a)), " Email: " + a["m"] if a["m"] else "") for a in A))
            + absx
            + kwx
        )
        for a in A:
            a["note"] = None
    elif st == "amsart":
        cls = "amsart"
        front = (
            "\\title{%s}\n" % ti
            + "\n".join(
                "\\author{%s}\n%s%s%s"
                % (
                    a["n"],
                    "".join("\\address{%s}\n" % x for x in P(a)),
                    "\\email{%s}\n" % a["m"] if a["m"] else "",
                    "\\thanks{%s}\n" % a["note"] if a["note"] else "",
                )
                for a in A
            )
            + ("\\keywords{%s}\n" % ", ".join(kw) if kw else "")
            + absx
            + "\\maketitle\n"
        )
    elif st in ("elsnum", "elsplain"):
        cls = r.choice(["[preprint,12pt]elsarticle", "[review]elsarticle", "[final,3p,times,twocolumn]elsarticle", "elsarticle"])
        L = "abcdefg"
        one = all(a["p"] == A[0]["p"] for a in A) and len(places) == 1
        front = (
            "\\begin{frontmatter}\\title{%s}\n" % ti
            + "\n".join(
                "\\author%s{%s%s}%s"
                % (
                    "" if one else "[%s]" % ",".join("p%d" % k for k in a["p"]),
                    a["n"],
                    "\\corref{c}" if a["note"] else "",
                    "\\ead{%s}" % a["m"] if a["m"] else "",
                )
                for a in A
            )
            + "\n"
            + "\n".join(
                ("\\address%s{%s}" if st == "elsnum" else "\\affiliation%s{organization={%s}}")
                % ("" if one else "[p%d]" % i, p["t"] if st == "elsnum" else p["t"].split(",")[0])
                for i, p in enumerate(places)
            )
            + "\n"
            + "".join("\\cortext[c]{%s}" % a["note"] for a in A if a["note"])
            + absx
            + ("\\begin{keyword}%s\\end{keyword}\n" % " \\sep ".join(kw) if kw else "")
            + "\\end{frontmatter}\n"
        )
        if st == "elsplain":
            for p in places:
                p["t"] = p["t"].split(",")[0]
    elif st in ("ieeeconf", "ieeeand"):
        cls = "[conference]IEEEtran"
        front = (
            "\\title{%s}\n\\author{%s}\\maketitle\n"
            % (
                ti,
                (
                    "\n\\and\n".join(
                        "\\IEEEauthorblockN{%s%s}\\IEEEauthorblockA{%s%s}"
                        % (a["n"], nt(a), "\\\\".join(P(a)), "\\\\" + a["m"] if a["m"] else "")
                        for a in A
                    )
                    if st == "ieeeconf"
                    else "\\IEEEauthorblockN{%s}\n%s"
                    % (
                        ", ".join(a["n"] + "\\IEEEauthorrefmark{%s}" % "}\\IEEEauthorrefmark{".join(str(k + 1) for k in a["p"]) for a in A),
                        "\n".join("\\IEEEauthorblockA{\\IEEEauthorrefmark{%d}%s}" % (i + 1, p["t"]) for i, p in enumerate(places)),
                    )
                ),
            )
            + absx
            + ("\\begin{IEEEkeywords}\n%s\n\\end{IEEEkeywords}\n" % ", ".join(kw) if kw else "")
        )
        if st == "ieeeand":
            for a in A:
                a["m"] = a["note"] = None
    elif st == "ieeejour":
        cls = "[journal]IEEEtran"
        front = (
            "\\title{%s}\n\\author{%s}\\maketitle\n"
            % (
                ti,
                ", ".join(
                    a["n"]
                    + "\\thanks{%s is with the %s.%s}"
                    % (a["n"].split()[0], " and the ".join(P(a)), " E-mail: " + a["m"] + "." if a["m"] else "")
                    for a in A
                ),
            )
            + absx
            + ("\\begin{IEEEkeywords}\n%s\n\\end{IEEEkeywords}\n" % ", ".join(kw) if kw else "")
        )
        for a in A:
            a["note"] = None
    elif st == "llncs":
        cls = "llncs"
        front = "\\title{%s}\n\\author{%s}\n\\institute{%s}\\maketitle\n" % (
            ti,
            " \\and ".join(a["n"] + "\\inst{%s}" % ",".join(str(k + 1) for k in a["p"]) + nt(a) for a in A),
            " \\and ".join(p["t"] for p in places),
        ) + "\\begin{abstract}\n%s\n%s\\end{abstract}\n" % (abst, "\\keywords{%s}\n" % " \\and ".join(kw) if kw else "")
        for a in A:
            a["m"] = None
    elif st in ("revtex", "revtexsup"):
        cls = r.choice(["[aps,prl,reprint%s]revtex4-2", "[aps,pra,preprint%s]revtex4-2", "[aip,reprint%s]revtex4-2"]) % (
            ",superscriptaddress" if st == "revtexsup" else ""
        )
        front = (
            "\\title{%s}\n" % ti
            + "\n".join(
                "\\author{%s}%s%s\n%s"
                % (
                    a["n"],
                    "\\email{%s}" % a["m"] if a["m"] else "",
                    "\\altaffiliation{%s}" % a["note"] if a["note"] else "",
                    "".join("\\affiliation{%s}\n" % x for x in P(a)),
                )
                for a in A
            )
            + absx
            + "\\maketitle\n"
        )
        kw = []
    elif st == "acmart":
        cls = r.choice(["[sigconf,nonacm]acmart", "[acmsmall,nonacm]acmart", "[manuscript,nonacm]acmart"])
        for p in places:
            p["t"] = p["t"].split(",")[0]
        for a in A:
            if not a["m"]:
                a["m"] = a["n"].split()[-1].lower() + "@mill.example.org"
        front = (
            "\\title{%s}\n" % ti
            + "".join(
                "\\author{%s}%s\n%s\\email{%s}\n"
                % (
                    a["n"],
                    "\\authornote{%s}" % a["note"] if a["note"] else "",
                    "".join("\\affiliation{\\institution{%s}\\city{Lowton}\\country{Norland}}\n" % x for x in P(a)),
                    a["m"],
                )
                for a in A
            )
            + absx
            + ("\\keywords{%s}\n" % ", ".join(kw) if kw else "")
            + "\\maketitle\n"
        )
    elif st == "mnras":
        cls = "[fleqn,usenatb]mnras"
        front = (
            "\\title[Short]{%s}\n\\author[A. Example et al.]{%s\\\\\n%s}\n\\date{}\\pubyear{2029}\\begin{document}\\label{firstpage}\\maketitle\n"
            % (
                ti,
                ", ".join(a["n"] + "$^{%s}$" % ",".join(str(k + 1) for k in a["p"]) + nt(a) for a in A),
                "\\\\\n".join("$^{%d}$%s" % (i + 1, p["t"]) for i, p in enumerate(places)),
            )
            + absx
            + ("\\begin{keywords}\n%s\n\\end{keywords}\n" % " -- ".join(kw) if kw else "")
        )
        for a in A:
            a["m"] = None
    o = ""
    c = cls
    if c[0] == "[":
        o, c = c[: c.index("]") + 1], c[c.index("]") + 1 :]
    if st not in ("acmart", "mnras") and r.random() < 0.4:
        pre.append("\\usepackage[hidelinks]{hyperref}")
    d = OUT + "a%04d" % s
    os.makedirs(d, exist_ok=True)
    if st == "mnras":
        front, rest = front.split("\\begin{document}")
        pre.append(front)
        front = rest
    open(d + "/main.tex", "w").write(
        "\\documentclass%s{%s}\n\\usepackage[T1]{fontenc}\n%s%s\n\\begin{document}\n%s\n\\section{Introduction}\n%s\n\n%s\n\\section{Mills}\n%s\n\\end{document}\n"
        % (
            o,
            c,
            "" if st in ("acmart",) else "\\usepackage{amsmath}\n",
            "\n".join(pre),
            front,
            " ".join(sen() for _ in range(5)),
            " ".join(sen() for _ in range(6)),
            " ".join(sen() for _ in range(5)),
        )
    )
    json.dump(
        {"style": st, "title": ti, "authors": A, "places": [p["t"] for p in places], "abstract": abst, "keywords": kw},
        open(d + "/truth.json", "w"),
    )


def by_hand(s):
    r = random.Random(s)
    used = set()

    def u(cap=False):
        while True:
            w = "".join(r.choice("bcdfghklmnprstvwz") + r.choice("aeiou") for _ in range(3)) + "n"
            if w not in used:
                used.add(w)
                return w.title() if cap else w

    sen = lambda: r.choice(
        [
            "The %s stands by the %s and %s is closed.",
            "In May the %s asks for the %s, as %s says.",
            "Of the %s and the %s only %s stays dry.",
        ]
    ) % (r.choice(W), r.choice(W), u())
    na = r.choice([1, 2, 3, 3, 4, 5, 6, 8])
    np = min(na, r.choice([1, 2, 2, 3, 4]))
    kind = lambda: r.choice(
        ["School of %s", "Department of %s", "University of %s", "Institute for %s Research", "%s Laboratory", "Dept. of %s"]
    ) % u(True)
    places = [
        kind()
        + (
            ", " + r.choice(["Lower City", "Hill Road 4", "12345 Vale"]) + ", " + r.choice(["Norland", "Germany", "France", "USA"])
            if r.random() < 0.6
            else ""
        )
        for _ in range(np)
    ]
    A = [
        {
            "n": r.choice(FN) + " " + (r.choice("ABCDE") + ". " if r.random() < 0.2 else "") + u(True),
            "p": [min(i, r.randrange(np)) if i >= np else i],
            "m": None,
            "note": None,
        }
        for i in range(na)
    ]
    for a in A:
        if np > 1 and r.random() < 0.25:
            a["p"] = sorted(set(a["p"] + [r.randrange(np)]))
    seen = []
    for a in A:
        seen += [k for k in a["p"] if k not in seen]
    places = [places[k] for k in seen]
    for a in A:
        a["p"] = sorted(seen.index(k) for k in a["p"])
    ti = "On the %s of the %s and the %s" % (r.choice(W), r.choice(W), u())
    abst = " ".join(sen() for _ in range(r.randint(2, 5)))
    kw = [r.choice(W) + " " + u() for _ in range(3)] if r.random() < 0.6 else []
    lab = r.choice([lambda k: str(k + 1)] * 3 + [lambda k: "abcdefg"[k]] * 2)
    sup = r.choice(["$^{%s}$", "$^{%s}$", "\\textsuperscript{%s}", "${}^{%s}$", "$^{\\text{%s}}$"])
    if np == 1 and r.random() < 0.5:
        mk = lambda a: ""
        pm = lambda k: ""
    else:
        mk = lambda a: sup % r.choice([",", ", ", ","] if "text" in sup else [","]).join(lab(k) for k in a["p"])
        pm = lambda k: sup % lab(k) + r.choice(["", "~", " ", "\\,"])
    nb = lambda x: r.choice(["%s"] * 3 + ["\\textbf{%s}"]) % x
    bold = r.random() < 0.3
    names = [(("\\textbf{%s}" if bold else "%s") % a["n"]) + mk(a) for a in A]
    sep = r.choice([", ", ",\n", " \\quad ", "\\hspace{1em} ", " \\qquad ", ", \\,"])
    if na > 3 and r.random() < 0.6:
        c = (na + 1) // 2
        nl = (sep.join(names[:c]), sep.join(names[c:]))
        nm = nl[0] + r.choice(["\\\\\n", ",\\\\\n" if "," in sep else "\\\\\n"]) + nl[1]
    else:
        nm = (
            (sep.join(names[:-1]) + (", and " if na > 2 and "," in sep else " and " if "," in sep else sep) + names[-1])
            if na > 1
            else names[0]
        )
    one = r.random() < 0.3 and np > 1
    sty = r.choice(["", "\\small ", "\\normalsize ", "\\itshape ", "\\small\\itshape "])
    lines = [pm(k) + p for k, p in enumerate(places)]
    if one:
        lines = [r.choice([" \\quad ", ", ", "\\hspace{1em}"]).join(lines)]
    # \\author is a tabular: no group goes over its lines
    pl = r.choice(["\\\\\n", "\\\\[2pt]\n"]).join("{%s%s}" % (sty, x) for x in lines)
    mail = ""
    if r.random() < 0.5:
        us = [a["n"].split()[-1].lower() for a in A]
        mail = "\\\\\n" + r.choice(
            [
                "\\texttt{\\{%s\\}@mill.example.org}" % ",".join(us),
                "\\texttt{%s@mill.example.org}" % us[0],
                "{\\small\\ttfamily %s}" % ", ".join(x + "@mill.example.org" for x in us[:3]),
            ]
        )
    for a in A:
        if a["n"].split()[-1].lower() in mail:
            a["m"] = a["n"].split()[-1].lower() + "@mill.example.org"
    star = ""
    if r.random() < 0.3:
        a = r.choice(A)
        a["note"] = r.choice(["Equal contribution. ", "Corresponding author. ", "Work done at the mill. "]) + sen()
        a["star"] = True
        i = nm.index(a["n"])
        j = i + len(a["n"]) + (1 if bold else 0)
        nm = nm[:j] + "$^*$" + nm[j:] if r.random() < 0.5 else nm[:j] + "\\thanks{%s}" % a["note"] + nm[j:]
        if "\\thanks" not in nm:
            star = "\\\\\n" + r.choice(["$^*$", "{\\footnotesize $^*$", "\\small $^{*}$"])
            star += a["note"] + ("}" if "{\\foot" in star else "")
        a["thanks"] = "\\thanks" in nm
    body = nm + r.choice(["\\\\\n", "\\\\[1ex]\n", "\\\\[0.3cm]\n", "\\vspace{2mm}\\\\\n"]) + pl + mail + star
    k = r.random()
    th = any(a.get("thanks") for a in A)
    d = OUT + "a%04d" % s
    os.makedirs(d, exist_ok=True)
    cls = r.choice(["article"] * 5 + ["[twocolumn]article", "[11pt]article", "scrartcl"])
    if k < 0.6 or th:
        front = "\\title{%s}\n\\author{%s}\n%s\\maketitle\n" % (
            r.choice(["%s", "\\textbf{%s}", "\\Large\\bfseries %s", "\\vspace{-1cm}%s"]) % ti,
            body,
            r.choice(["", "\\date{}\n", "\\date{May 2029}\n"]),
        )
    elif k < 0.85:
        front = "\\begin{center}\n%s\n\n%s\n\\end{center}\n" % (
            r.choice(["{\\Large\\bf %s}\\\\[1em]", "{\\LARGE %s\\par}\\vspace{5mm}", "\\textbf{\\Large %s}"]) % ti,
            body,
        )
    else:
        front = "\\twocolumn[{\\begin{center}{\\Large\\bf %s}\\\\[1em]\n%s\n\\end{center}\\vspace{5mm}}]\n" % (ti, body)
        cls = "article"
    ab = (
        r.choice(
            ["\\begin{abstract}\n%s\n\\end{abstract}\n"] * 3
            + [
                "\\begin{center}\\textbf{Abstract}\\end{center}\n%s\n\n",
                "\\noindent\\textbf{Abstract.} %s\n\n",
                "\\section*{Abstract}\n%s\n\n",
            ]
        )
        % abst
    )
    kx = (
        r.choice(
            [
                "\n\\noindent\\textbf{Keywords:} %s\n",
                "\n\\noindent{\\bf Key words:} %s\n",
                "\n\\textit{Keywords:} %s\n",
                "\n\\vspace{1mm}\\noindent\\textbf{Keywords.} %s.\n",
            ]
        )
        % ", ".join(kw)
        if kw
        else ""
    )
    o = ""
    c = cls
    if c[0] == "[":
        o, c = c[: c.index("]") + 1], c[c.index("]") + 1 :]
    open(d + "/main.tex", "w").write(
        "\\documentclass%s{%s}\n\\usepackage[T1]{fontenc}\n\\usepackage{amsmath}\n%s\\begin{document}\n%s%s%s\n\\section{Introduction}\n%s\n\n%s\n\\section{Mills}\n%s\n\\end{document}\n"
        % (
            o,
            c,
            r.choice(["", "\\usepackage[hidelinks]{hyperref}\n", "\\usepackage{times}\n"]),
            front,
            ab,
            kx,
            " ".join(sen() for _ in range(5)),
            " ".join(sen() for _ in range(6)),
            " ".join(sen() for _ in range(5)),
        )
    )
    json.dump(
        {
            "style": "handmarks" if mk(A[0]) else "hand",
            "hand": True,
            "title": ti,
            "authors": A,
            "places": places,
            "abstract": abst,
            "keywords": kw,
        },
        open(d + "/truth.json", "w"),
    )


for s in range(seed0, seed0 + nd):
    (by_hand if HAND else by_class)(s)
