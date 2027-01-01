"""made/formulas.py OUT SEED DOCUMENTS: formulas by chance, parts in parts, with the signs, accents and matrices of amsmath."""

import random, sys, os

OUT = sys.argv[1] + "/"
seed0, nd = int(sys.argv[2]), int(sys.argv[3])
GR = "alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta kappa lambda mu nu xi pi rho sigma tau phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega".split()
BIN = "+ - + - \\cdot \\times \\pm \\mp \\cup \\cap \\setminus \\circ \\oplus \\otimes \\wedge \\vee \\ast / \\star \\odot \\sqcup \\bullet \\div".split()
REL = "= = = < > \\le \\ge \\ne \\in \\notin \\subset \\subseteq \\to \\approx \\sim \\equiv \\ll \\gg \\simeq \\cong \\propto \\mapsto \\Rightarrow \\iff \\mid \\parallel \\perp \\prec \\succeq \\supset \\rightarrow \\leftrightarrow := \\leqslant \\gtrsim \\lesssim \\models \\vdash \\ni \\triangleq \\doteq \\hookrightarrow \\leftarrow \\not= \\not\\in \\nsubseteq \\asymp".split()
FUN = "sin cos tan log ln exp max min sup inf lim det dim ker arg gcd deg Pr cosh arctan limsup liminf".split()
ACC = "hat tilde bar vec dot ddot widehat widetilde overline underline check breve".split()
STY = "mathbf mathcal mathbb mathrm mathsf mathfrak boldsymbol mathtt mathit".split()


class F:
    def __init__(s, r):
        s.r = r

    def let(s):
        r = s.r
        x = r.random()
        if x < 0.55:
            return r.choice("abcdefghijklmnopqrstuvwxyz")
        if x < 0.72:
            return r.choice("ABCDEFGHJKLMNPQRSTUVWXYZ")
        if x < 0.94:
            return "\\" + r.choice(GR) + " "
        return r.choice(
            [
                "\\ell ",
                "\\hbar ",
                "\\nabla ",
                "\\partial ",
                "\\infty ",
                "\\emptyset ",
                "\\aleph ",
                "\\Re ",
                "\\imath ",
                "\\top ",
                "\\dagger ",
            ]
        )

    def num(s):
        return s.r.choice([str(s.r.randint(0, 9)), str(s.r.randint(10, 999)), "%.2f" % (s.r.random() * 10), "1{,}000", "0.05"])

    def atom(s, d):
        r = s.r
        x = r.random()
        if d <= 0:
            return s.let() if x < 0.75 else s.num()
        if x < 0.3:
            return s.let()
        if x < 0.38:
            return s.num()
        if x < 0.60:
            return s.script(d)
        if x < 0.68:
            return r.choice(["\\frac", "\\frac", "\\dfrac", "\\tfrac"]) + "{%s}{%s}" % (s.expr(d - 1), s.expr(d - 1))
        if x < 0.72:
            return "\\sqrt%s{%s}" % (r.choice(["", "", "[3]", "[n]", "[%s]" % s.expr(0)]), s.expr(d - 1))
        if x < 0.78:
            return "\\%s{%s}" % (r.choice(ACC), s.let() if r.random() < 0.8 else s.expr(d - 1, 1))
        if x < 0.84:
            return "\\%s{%s}" % (r.choice(STY), r.choice("ABCDEFGHKLMNPQRSTXYZ"))
        if x < 0.92:
            a, b = r.choice(
                [
                    ("(", ")"),
                    ("(", ")"),
                    ("[", "]"),
                    ("\\{", "\\}"),
                    ("|", "|"),
                    ("\\|", "\\|"),
                    ("\\langle ", "\\rangle "),
                    ("\\lfloor ", "\\rfloor "),
                    ("\\lceil ", "\\rceil "),
                ]
            )
            e = s.expr(d - 1)
            return r.choice([a + e + b, a + e + b, "\\left%s %s\\right%s " % (a, e, b), "\\bigl%s %s\\bigr%s " % (a, e, b)])
        if x < 0.95:
            return "\\%s%s %s" % (r.choice(FUN), r.choice(["", "", "^2", "_{%s}" % s.expr(0)]), r.choice([s.let(), "(%s)" % s.expr(d - 1)]))
        if x < 0.97:
            return r.choice(
                [
                    "\\text{if }",
                    "\\mathrm{%s}" % r.choice(["loss", "mill", "rye", "obs"]),
                    "\\operatorname{%s}" % r.choice(["rank", "tr", "argmax", "Var"]),
                    "\\text{ and }",
                ]
            )
        if x < 0.985:
            return "\\binom{%s}{%s}" % (s.expr(d - 1, 1), s.expr(d - 1, 1))
        return r.choice(
            [
                "\\underbrace{%s}_{%s}" % (s.expr(d - 1), s.expr(0)),
                "\\overbrace{%s}^{%s}" % (s.expr(d - 1), s.expr(0)),
                "\\overset{%s}{%s}" % (s.expr(0, 1), r.choice(["=", "\\to", s.let()])),
                "\\underset{%s}{%s}" % (s.expr(0), s.let()),
                "\\xrightarrow{%s}" % s.expr(0),
                "\\stackrel{%s}{=}" % s.let(),
                "\\boxed{%s}" % s.expr(d - 1),
                "{}_{%s}F_{%s}" % (s.num(), s.num()),
            ]
        )

    def script(s, d):
        r = s.r
        b = s.let()
        e = lambda: r.choice([s.let(), s.num(), s.expr(d - 1), s.let() + s.let(), s.let() + "," + s.let(), s.let() + r.choice("+-") + "1"])
        x = r.random()
        sup = lambda: r.choice([e(), e(), "2", "*", "\\prime", "T", "\\top", "-1", "+", "(%s)" % s.let(), "\\dagger"])
        if x < 0.4:
            return "%s_{%s}" % (b, e())
        if x < 0.65:
            return "%s^{%s}" % (b, sup())
        if x < 0.9:
            return r.choice(["%s_{%s}^{%s}", "%s^{%s}_{%s}"]) % (b, e(), sup()) if r.random() < 0.6 else "%s_{%s}^{%s}" % (b, e(), sup())
        return r.choice(["%s'" % b, "%s''" % b, "%s'_{%s}" % (b, e()), "%s_{%s}'" % (b, e())])

    def big(s, d):
        r = s.r
        v = r.choice("ijkn")
        o = r.choice(["sum", "sum", "prod", "int", "bigcup", "bigcap", "bigoplus", "oint", "iint", "bigvee", "coprod"])
        lo = r.choice(
            [
                "%s=%s" % (v, r.choice(["0", "1"])),
                "%s \\in %s" % (v, s.let()),
                s.let(),
                "%s<%s" % (v, s.let()),
                "\\substack{%s<n\\\\ %s\\ne 0}" % (v, v),
            ]
        )
        hi = r.choice(["n", "N", "\\infty ", s.let() + "-1", ""])
        return "\\%s%s_{%s}%s %s" % (o, r.choice(["", "", "\\limits"]), lo, "^{%s}" % hi if hi else "", s.term(d - 1)) + (
            " \\,d" + r.choice("xyt") if "int" in o else ""
        )

    def term(s, d):
        return "".join(s.atom(d) for _ in range(s.r.choice([1, 1, 2, 3])))

    def expr(s, d, n=None):
        r = s.r
        n = n or r.choice([1, 2, 2, 3])
        o = s.term(d)
        for _ in range(n - 1):
            o += " " + r.choice(BIN) + " " + s.term(d)
        return ("-" if r.random() < 0.1 else "") + o

    def eq(s, d):
        r = s.r
        o = s.expr(d)
        for _ in range(r.choice([0, 1, 1, 2])):
            o += " " + r.choice(REL) + " " + (s.big(d) if r.random() < 0.25 else s.expr(d))
        return o

    def mat(s, d):
        r = s.r
        e = r.choice(["pmatrix", "bmatrix", "cases", "vmatrix", "matrix", "array"])
        n = r.randint(2, 3)
        m = 2 if e == "cases" else r.randint(2, 3)
        c = lambda k: (
            s.expr(r.choice([0, 0, 1]), 1)
            if e != "cases" or not k
            else r.choice(["\\text{if } ", "\\text{for } ", ""]) + s.let() + r.choice([">", "<", "=", "\\le "]) + s.num()
        )
        return s.let() + " = \\begin{%s}%s %s \\end{%s}" % (
            e,
            "{%s}" % ("c" * m) if e == "array" else "",
            "\\\\ ".join(" & ".join(c(k) for k in range(m)) for _ in range(n)),
            e,
        )


W = "mill river stone wheel barn field cart sack flour bread".split()
for S in range(seed0, seed0 + nd):
    r = random.Random(S)
    f = F(r)
    b = []
    for k in range(45):
        x = r.random()
        d = r.choice([1, 1, 2, 2, 3])
        w = "The %s and the %s hold " % (r.choice(W), r.choice(W))
        if x < 0.45:
            b.append(w + "$%s$ in the spring." % f.eq(d))
        elif x < 0.7:
            b.append(w + "\n\\[ %s%s \\]\nin the spring." % (f.eq(d), r.choice([",", ".", ""])))
        elif x < 0.8:
            b.append(w + "\n\\begin{equation}\\label{e%d}\n%s\n\\end{equation}\nin the spring." % (k, f.eq(d)))
        elif x < 0.9:
            b.append(
                w
                + "\n\\begin{align%s}\n%s\n\\end{align%s}\nin the spring."
                % (
                    (e := r.choice(["", "*"])),
                    " \\\\\n".join("%s &%s %s" % (f.expr(1), r.choice(["=", "\\le ", ">"]), f.expr(d)) for _ in range(r.randint(2, 3))),
                    e,
                )
            )
        else:
            b.append(w + "\n\\[ %s \\]\nin the spring." % f.mat(d))
    d = OUT + "m%04d" % S
    os.makedirs(d, exist_ok=True)
    open(d + "/main.tex", "w").write(
        "\\documentclass{article}\n\\usepackage[T1]{fontenc}\n\\usepackage{amsmath,amssymb}\n\\title{Formulas by chance}\\author{Ada Example}\n\\begin{document}\\maketitle\n\\section{Formulas}\n"
        + "\n\n".join(b)
        + "\n\\end{document}\n"
    )
