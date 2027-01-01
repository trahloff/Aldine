"""made/heads.py OUT SEED DOCUMENTS: tables by chance with a first row of spans and a second one that is a head or data,
with and without lines below, also again in the middle; truth.json beside each says which rows are heads."""

import random, sys, os, json

OUT = sys.argv[1] + "/"
seed0, nd = int(sys.argv[2]), int(sys.argv[3])
W = "mill river stone wheel barn field cart sack flour bread oak elm gate road hill vale farm yard horse rope lamp well tower bridge meadow".split()
A = "Upper Lower Old New Red Blue North South East West Long Short Dry Wet First Second Third".split()


def tab(r, k):
    name = lambda: r.choice(A) + " " + r.choice(W)
    d = lambda: "%.2f" % (r.random() * r.choice([1, 10, 100]))
    H = ["Rye", "Oats", "Bran", "Load", "Share", "Time", "Price"]
    g = r.randint(2, 3)
    w = r.choice([2, 2, 3])
    one = r.sample(H, w)
    sub = one * g if r.random() < 0.7 else sum((r.sample(H, w) for _ in range(g)), [])
    corner = r.choice(["", "Mill"])
    bold = r.random() < 0.3
    b = (lambda x: "\\textbf{%s}" % x if x else x) if bold else (lambda x: x)
    truth = r.choice(["two", "two", "two", "data", "closed"])
    up = [corner if r.random() < 0.3 else ""] + ["\\multicolumn{%d}{c}{%s}" % (w, b(name())) for _ in range(g)]
    part = "".join("\\cmidrule(lr){%d-%d}" % (2 + i * w, 1 + (i + 1) * w) for i in range(g))
    how = r.choice(["none", "between", "under", "full"])
    l = ["\\toprule", " & ".join(up) + "\\\\" + (part if how == "between" else "")]
    nr = r.randint(3, 6)
    n = g * w
    if truth == "two":
        l.append(
            " & ".join([b(corner)] + [b(x) for x in sub]) + "\\\\" + (part if how == "under" else "\\midrule" if how == "full" else "")
        )
    elif truth == "closed":
        l.append(" & ".join([name()] + [r.choice(["closed", "closed", "open"]) for _ in range(n)]) + "\\\\")
    rows = [
        " & ".join([name()] + [r.choice(["yes", "no", "partly"]) if truth == "data" else d() for _ in range(n)]) + "\\\\" for _ in range(nr)
    ]
    again = truth == "two" and r.random() < 0.3
    if again:
        up2 = [up[0]] + ["\\multicolumn{%d}{c}{%s}" % (w, b(name())) for _ in range(g)]
        rows += [
            "\\midrule",
            " & ".join(up2) + "\\\\" + (part if how == "between" else ""),
            " & ".join([b(corner)] + [b(x) for x in sub]) + "\\\\" + ("\\midrule" if how == "full" else ""),
        ] + [" & ".join([name()] + [d() for _ in range(n)]) + "\\\\" for _ in range(3)]
    return "\\begin{table}[p]\\centering\\caption{T%d %s %s%s.}\n\\begin{tabular}{l%s}\n%s\n\\bottomrule\\end{tabular}\\end{table}\n" % (
        k,
        truth,
        how,
        " again" if again else "",
        "c" * n,
        "\n".join(l + rows),
    ), {"k": k, "truth": truth, "how": how, "again": again, "n": nr}


for s in range(seed0, seed0 + nd):
    r = random.Random(s)
    T = [tab(r, k) for k in range(12)]
    d = OUT + "k%04d" % s
    os.makedirs(d, exist_ok=True)
    open(d + "/main.tex", "w").write(
        "\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\\section{Mills}\n"
        + "".join(t + ("\\clearpage\n" if i % 4 == 3 else "") for i, (t, _) in enumerate(T))
        + "\\end{document}\n"
    )
    json.dump([x for _, x in T], open(d + "/truth.json", "w"))
