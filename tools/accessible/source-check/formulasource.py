"""Reads formulas from LaTeX source and from MathML into one neutral form: signs in order, with marks for what is in what."""

import re, sys, os, glob, json, unicodedata, collections
import xml.etree.ElementTree as ET

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from source import args, group, skip, macros

# the names of signs, by the LaTeX project: unicode-math-table.tex of a TeX tree
TABLE = os.environ.get("SIGNS", "unicode-math-table.tex")


class Unknown(Exception):
    pass


SAME = {
    "⋅": "·",
    "∙": "·",
    "•": "·",
    "-": "−",
    "‐": "−",
    "–": "−",
    "∗": "*",
    "⋆": "*",
    "★": "*",
    "∣": "|",
    "∥": "‖",
    "‖": "‖",
    "⟨": "〈",
    "⟩": "〉",
    "<": "<",
    "〈": "〈",
    "⋯": "…",
    "⋮": "…",
    "⋱": "…",
    "…": "…",
    "∶": ":",
    "ı": "i",
    "ȷ": "j",
    "△": "Δ",
    "∆": "Δ",
    "▵": "Δ",
    "µ": "μ",
    "Ω": "Ω",
    "ς": "σ",
    "ϱ": "ρ",
    "ϵ": "ε",
    "ϑ": "θ",
    "ϕ": "φ",
    "ϖ": "π",
    "ϰ": "κ",
    "ħ": "ℏ",
    "∅": "∅",
    "⌀": "∅",
    "ø": "∅",
    "⟶": "→",
    "⟵": "←",
    "⟹": "⇒",
    "⟺": "⇔",
    "⟷": "↔",
    "⟸": "⇐",
    "⟼": "↦",
    "≜": "≜",
    "□": "□",
    "◻": "□",
    "■": "■",
    "◼": "■",
    "∖": "\\",
    "⧵": "\\",
    "˙": "˙",
    "ˆ": "^",
    "˜": "~",
    "∼": "~",
    "¬": "¬",
    "⩽": "≤",
    "⩾": "≥",
    "≦": "≤",
    "≧": "≥",
    "↦": "↦",
    "∕": "/",
    "⁄": "/",
    "─": "−",
    "’": "′",
    "'": "′",
    "`": "‘",
    "″": "′′",
    "‴": "′′′",
    "⁗": "′′′′",
    "≔": ":=",
    "≕": "=:",
    "∷": "::",
    "ˣ": "x",
}


def sign(c):
    out = ""
    for x in c:
        y = SAME.get(x)
        if y is None:
            y = unicodedata.normalize("NFKC", x) if x not in "…" else x
            y = "".join(SAME.get(z, z) for z in y)
        out += y
    return out


GREEK = {}
for (
    n
) in "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega".split():
    u = "LAMDA" if n == "lambda" else n.upper()
    GREEK[n] = unicodedata.lookup("GREEK SMALL LETTER " + u)
    GREEK[n.capitalize()] = unicodedata.lookup("GREEK CAPITAL LETTER " + u)
    GREEK["var" + n] = GREEK[n]
    GREEK["var" + n.capitalize()] = GREEK[n.capitalize()]
    GREEK["up" + n] = GREEK[n]
    GREEK["bm" + n] = GREEK[n]
GREEK["digamma"] = "ϝ"
SYM = {}
if not os.path.exists(TABLE):
    sys.exit("SIGNS has to name unicode-math-table.tex; kpsewhich finds it in a TeX tree")
for l in open(TABLE):
    m = re.match(r'\\UnicodeMathSymbol\{"([0-9A-F]+)\}\{\\(\w+) *\}\{\\(\w+)', l)
    if m:
        SYM[m[2]] = chr(int(m[1], 16))
SYM.update(GREEK)
SYM.update(
    le="≤",
    leq="≤",
    leqslant="≤",
    leqq="≤",
    ge="≥",
    geq="≥",
    geqslant="≥",
    geqq="≥",
    ne="≠",
    neq="≠",
    to="→",
    gets="←",
    land="∧",
    lor="∨",
    lnot="¬",
    neg="¬",
    dots="…",
    ldots="…",
    cdots="…",
    vdots="…",
    ddots="…",
    dotsc="…",
    dotsb="…",
    dotsm="…",
    dotsi="…",
    dotso="…",
    hdots="…",
    mid="|",
    vert="|",
    lvert="|",
    rvert="|",
    Vert="‖",
    lVert="‖",
    rVert="‖",
    parallel="‖",
    colon=":",
    cdot="·",
    cdotp="·",
    ldotp=".",
    bullet="·",
    ast="*",
    star="*",
    times="×",
    pm="±",
    mp="∓",
    infty="∞",
    partial="∂",
    nabla="∇",
    in_="∈",
    notin="∉",
    ell="ℓ",
    hbar="ℏ",
    Re="R",
    Im="I",
    emptyset="∅",
    varnothing="∅",
    forall="∀",
    exists="∃",
    nexists="∄",
    sum="∑",
    prod="∏",
    coprod="∐",
    int="∫",
    iint="∬",
    iiint="∭",
    oint="∮",
    cup="∪",
    cap="∩",
    bigcup="⋃",
    bigcap="⋂",
    bigoplus="⨁",
    bigotimes="⨂",
    bigvee="⋁",
    bigwedge="⋀",
    bigsqcup="⨆",
    biguplus="⨄",
    bigodot="⨀",
    sim="~",
    simeq="≃",
    approx="≈",
    cong="≅",
    equiv="≡",
    propto="∝",
    langle="〈",
    rangle="〉",
    lceil="⌈",
    rceil="⌉",
    lfloor="⌊",
    rfloor="⌋",
    prime="′",
    backprime="‵",
    degree="°",
    circ="∘",
    deg=None,
    top="⊤",
    bot="⊥",
    perp="⊥",
    triangle="Δ",
    dagger="†",
    ddagger="‡",
    dag="†",
    ddag="‡",
    backslash="\\",
    setminus="\\",
    smallsetminus="\\",
    rightarrow="→",
    leftarrow="←",
    longrightarrow="→",
    longleftarrow="←",
    Longrightarrow="⇒",
    Longleftrightarrow="⇔",
    Longleftarrow="⇐",
    implies="⇒",
    iff="⇔",
    impliedby="⇐",
    Rightarrow="⇒",
    Leftarrow="⇐",
    Leftrightarrow="⇔",
    leftrightarrow="↔",
    longleftrightarrow="↔",
    mapsto="↦",
    longmapsto="↦",
    hookrightarrow="↪",
    uparrow="↑",
    downarrow="↓",
    updownarrow="↕",
    leftarrowtail="↢",
    rightharpoonup="⇀",
    leadsto="⇝",
    rightsquigarrow="⇝",
    Box="□",
    square="□",
    blacksquare="■",
    qedsymbol="□",
    checkmark="✓",
    lbrace="{",
    rbrace="}",
    lbrack="[",
    rbrack="]",
    lparen="(",
    rparen=")",
    imath="i",
    jmath="j",
    S="§",
    P="¶",
    L="Ł",
    O="∅",
    mho="℧",
    wp="℘",
    aleph="ℵ",
    beth="ℶ",
    complement="∁",
    eth="ð",
    vee="∨",
    wedge="∧",
    coloneqq=":=",
    coloneq=":=",
    eqqcolon="=:",
    triangleq="≜",
    doteq="≐",
    models="⊨",
    vDash="⊨",
    vdash="⊢",
    dashv="⊣",
    Vdash="⊩",
    ll="≪",
    gg="≫",
    lll="⋘",
    ggg="⋙",
    subset="⊂",
    supset="⊃",
    subseteq="⊆",
    supseteq="⊇",
    subsetneq="⊊",
    supsetneq="⊋",
    nsubseteq="⊈",
    sqsubseteq="⊑",
    sqsupseteq="⊒",
    oplus="⊕",
    ominus="⊖",
    otimes="⊗",
    oslash="⊘",
    odot="⊙",
    bigcirc="○",
    bigtriangleup="Δ",
    lozenge="◊",
    Diamond="◇",
    diamond="⋄",
    amalg="⨿",
    uplus="⊎",
    sqcup="⊔",
    sqcap="⊓",
    wr="≀",
    ni="∋",
    owns="∋",
    prec="≺",
    succ="≻",
    preceq="⪯",
    succeq="⪰",
    lesssim="≲",
    gtrsim="≳",
    lessgtr="≶",
    asymp="≍",
    bowtie="⋈",
    Join="⋈",
    measuredangle="∡",
    angle="∠",
    because="∵",
    therefore="∴",
    flat="♭",
    natural="♮",
    sharp="♯",
    clubsuit="♣",
    diamondsuit="♢",
    heartsuit="♡",
    spadesuit="♠",
    surd="√",
    copyright="©",
    pounds="£",
    yen="¥",
    euro="€",
    textbackslash="\\",
    textasciitilde="~",
    textquotesingle="′",
    textgreater=">",
    textless="<",
    textbar="|",
    textdegree="°",
    textmu="μ",
    micro="μ",
    slash="/",
    ltimes="⋉",
    rtimes="⋊",
    upharpoonright="↾",
    restriction="↾",
    twoheadrightarrow="↠",
    rightleftharpoons="⇌",
    circledast="⊛",
    boxtimes="⊠",
    boxplus="⊞",
    gtrless="≷",
    nmid="∤",
    dotplus="∔",
    Cap="⋒",
    Cup="⋓",
    hslash="ℏ",
    lt="<",
    gt=">",
    AA="Å",
    ss="ß",
    ae="æ",
    oe="œ",
)
SYM["in"] = SYM.pop("in_")
SYM.pop("deg")
FUN = {
    k: k
    for k in "sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan log ln lg exp max min sup inf lim det dim ker gcd hom arg deg Pr".split()
}
FUN.update(limsup="limsup", liminf="liminf", injlim="injlim", projlim="projlim", varlimsup="lim", varliminf="lim", bmod="mod", mod="mod")
DROP = {
    "limits": "",
    "nolimits": "",
    "displaystyle": "",
    "textstyle": "",
    "scriptstyle": "",
    "scriptscriptstyle": "",
    "quad": "",
    "qquad": "",
    "nonumber": "",
    "notag": "",
    "label": "m",
    "bigl": "",
    "bigr": "",
    "bigm": "",
    "big": "",
    "Big": "",
    "Bigl": "",
    "Bigr": "",
    "Bigm": "",
    "bigg": "",
    "biggl": "",
    "biggr": "",
    "biggm": "",
    "Bigg": "",
    "Biggl": "",
    "Biggr": "",
    "Biggm": "",
    "hspace": "sm",
    "vspace": "sm",
    "hskip": "",
    "mathstrut": "",
    "strut": "",
    "mathsurround": "",
    "allowbreak": "",
    "break": "",
    "nobreak": "",
    "relax": "",
    "noindent": "",
    "hfill": "",
    "hfil": "",
    "hline": "",
    "phantom": "m",
    "hphantom": "m",
    "vphantom": "m",
    "color": "om",
    "cline": "m",
    "cmidrule": "opm",
    "toprule": "o",
    "midrule": "o",
    "bottomrule": "o",
    "newline": "",
    "small": "",
    "footnotesize": "",
    "scriptsize": "",
    "tiny": "",
    "normalsize": "",
    "large": "",
    "Large": "",
    "bf": "",
    "rm": "",
    "it": "",
    "cal": "",
    "tt": "",
    "sf": "",
    "sl": "",
    "sc": "",
    "em": "",
    "boldmath": "",
    "unboldmath": "",
    "bfseries": "",
    "itshape": "",
    "rmfamily": "",
    "ttfamily": "",
    "sffamily": "",
    "upshape": "",
    "normalfont": "",
    "mathop_": "",
    "thinspace": "",
    "medspace": "",
    "thickspace": "",
    "negthinspace": "",
    "enspace": "",
    "enskip": "",
    "space": "",
    "protect": "",
    "left_": "",
    "nolinebreak": "",
    "linebreak": "",
    "displaybreak": "o",
    "intertext_": "m",
    "tagsright": "",
    "raggedright": "",
    "centering": "",
    "selectfont": "",
    "ignorespaces": "",
    "null": "",
    "hss": "",
    "xspace": "",
    "pagebreak": "",
    "addlinespace": "o",
    "allowdisplaybreaks": "o",
    "smallskip": "",
    "mskip_": "",
    "nulldelimiterspace": "",
    "arraystretch": "",
    "setlength": "mm",
    "mathsemicolon": "",
}
STYLE = set(
    "mathrm mathbf mathit mathsf mathtt mathcal mathbb mathfrak mathscr mathnormal boldsymbol bm pmb mathbfit mathbfcal mathds mathbbm mathbfsf mathrsfs mathup mathord mathbin mathrel mathopen mathclose mathpunct mathinner mathop ensuremath smash mathclap mathrlap mathllap llap rlap clap symbf symrm symbb symcal symup bold scalebox0 mathbbmss operatorname operatorname* DeclareMathOperator0 text textrm textnormal textbf textit textsf texttt textsc textup textsl mbox hbox emph textmd underline0 uppercase0 lowercase0 textnormal fbox0 mathpzc mathbbb mathbfscr oldstylenums substack0 cancelto0 mathbfss textsuperscript0".split()
)
TEXT = set("text textrm textnormal textbf textit textsf texttt textsc textup textsl mbox hbox emph textmd".split())
ACC = set(
    "hat widehat tilde widetilde bar overline vec overrightarrow overleftarrow overleftrightarrow dot ddot dddot ddddot check widecheck breve acute grave mathring underline underbar underrightarrow underleftarrow wideparen overparen underparen utilde overbrace underbrace overbracket underbracket".split()
)
MATRIX = set(
    "matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix smallmatrix psmallmatrix bsmallmatrix array cases dcases rcases drcases aligned alignedat gathered split subarray align align* alignat alignat* gather gather* multline multline* eqnarray eqnarray* flalign flalign* matrix* pmatrix* bmatrix* NiceMatrix pNiceMatrix bNiceMatrix tabular".split()
)
WRAP = {
    "pmatrix": "()",
    "bmatrix": "[]",
    "Bmatrix": "{}",
    "vmatrix": "||",
    "Vmatrix": "‖‖",
    "psmallmatrix": "()",
    "bsmallmatrix": "[]",
    "cases": "{",
    "dcases": "{",
    "rcases": " }",
    "drcases": " }",
    "pmatrix*": "()",
    "bmatrix*": "[]",
    "pNiceMatrix": "()",
    "bNiceMatrix": "[]",
}


def chars(s):
    return [">s" if c == ">" else "；" if c == ";" else c for x in s if not x.isspace() for c in sign(x)]


class Reader:
    """tokens: a sign is itself; '<' 'R' '/' .. '>' what stands in what; ';' another row"""

    def __init__(s, M, depth=0):
        s.M = M
        s.n = 0

    def seq(s, t, text=False):
        out = []
        i = 0
        L = len(t)
        while i < L:
            i, x = s.atom(t, i, text)
            if x is None:
                continue
            if x[0] == "infix":
                rest = s.seq(t[i:], text)
                return [["F", out, rest]] if x[1] != "noline" else [["C", out, rest]]
            if x[0] == "script":
                base = out[-1] if out and out[-1][0] == "B" else None
                if not base:
                    base = ["B", None, None]
                    out.append(base)
                k = 1 if x[1] == "_" else 2
                if base[k] is not None:
                    if k == 2 and x[2] and (base[2][-1:] == ["′"] or x[2][0:1] == ["′"]):
                        base[2] = base[2] + x[2]
                    else:
                        out.append(["B", None, None])
                        out[-1][k] = x[2]
                else:
                    base[k] = x[2]
                continue
            out.append(x)
        return out

    def arg(s, t, i, text=False):
        i = skip(t, i)
        if i >= len(t):
            return i, []
        if t[i] == "{":
            e = group(t, i)
            return e, s.seq(t[i + 1 : e - 1], text)
        j, x = s.atom(t, i, text)
        return j, ([x] if x else [])

    def atom(s, t, i, text=False):
        s.n += 1
        if s.n > 20000:
            raise Unknown("too long")
        c = t[i]
        if c in " \n\t\1~":
            return i + 1, None
        if c == "{":
            e = group(t, i)
            return e, ["G", s.seq(t[i + 1 : e - 1], text)]
        if c == "}":
            return i + 1, None
        if text and c == "$":
            e = t.find("$", i + 1)
            e = len(t) if e < 0 else e
            return e + 1, ["G", s.seq(t[i + 1 : e])]
        if c == "$":
            return i + 1, None
        if c == "&":
            return i + 1, ["&"]
        if c in "_^" and not text:
            j, a = s.arg(t, i + 1)
            return j, ["script", c, a]
        if c == "'" and not text:
            j = i
            while j < len(t) and t[j] == "'":
                j += 1
            return j, ["script", "^", ["′"] * (j - i)]
        if c == "#":
            raise Unknown("#")
        if c != "\\":
            return i + 1, ["S", chars(c)] if chars(c) else None
        m = re.compile(r"\\([A-Za-z@]+|.)", re.S).match(t, i)
        if not m:
            return i + 1, None
        w = m[1]
        i = m.end()
        if w == "\\":
            (st, o), j = args(t, i, "so")
            if o is not None and not re.match(r"\s*-?[\d.]|\s*\\", o):
                _, j = args(t, i, "s")
            return j, [";"]
        if w in ("cr", "tabularnewline"):
            return i, [";"]
        if len(w) == 1 and not w.isalpha():
            if w in ",:;! >/-\n\t\1":
                return i, None
            if w == "|":
                return i, ["S", ["‖"]]
            if w in "{}%&#_$":
                return i, ["S", chars(w)]
            if w in "()[]":
                return i, None
            if text and w in "\"'`^~=.":
                j, a = s.arg(t, i, text)
                return j, ["G", a]
            raise Unknown("\\" + w)
        if w in s.M:
            n, d, b = s.M[w]
            a = []
            if n:
                a, i = args(t, i, ("o" if d is not None else "m") + "m" * (n - 1))
                if d is not None and a[0] is None:
                    a[0] = d
            # \foo* and \foo[..] may be read by tests inside
            if re.search(
                r"\\(@ifstar|@ifnextchar|ifx|if[a-z]|expandafter|csname|NewDocument|futurelet|edef|write|the(?![a-z])|vcenter|halign|raise|lower|hbox to|kern|setbox|ooalign|mathpalette|mathchoice|DeclareMath|ifthenelse|reflectbox|rotatebox|raisebox|includegraphics|tikz)",
                b,
            ):
                raise Unknown("\\" + w)
            for k, v in enumerate(a):
                b = b.replace("#%d" % (k + 1), v or "")
            s.n += 5
            # what a macro makes is read where it stands, with what follows it
            rest = b + (" " if re.search(r"\\[A-Za-z]+$", b) else "")
            return s.again(rest, t, i, text)
        if w in FUN:
            return i, ["S", chars(FUN[w])]
        if w in ("left", "right", "middle"):
            i = skip(t, i)
            if t[i : i + 1] == ".":
                return i + 1, None
            j, x = s.atom(t, i)
            return j, x
        if w in ("mkern", "mskip", "kern", "hskip", "vskip"):
            m = re.compile(
                r"\s*[-+]?\s*[\d.]+\s*(?:mu|pt|em|ex|cm|mm|in|sp)(?:\s*(?:plus|minus)\s*[\d.]+\s*(?:mu|pt|em|ex|cm|fil+))*|\s*\\[a-z]+"
            ).match(t, i)
            return (m.end() if m else i), None
        if w in DROP:
            _, i = args(t, i, DROP[w])
            return i, None
        if w in ("frac", "dfrac", "tfrac", "cfrac", "nicefrac", "sfrac", "flatfrac", "xfrac"):
            if w == "cfrac":
                _, i = args(t, i, "o")
            i, a = s.arg(t, i)
            i, b = s.arg(t, i)
            return i, ["F", a, b]
        if w in ("binom", "dbinom", "tbinom"):
            i, a = s.arg(t, i)
            i, b = s.arg(t, i)
            return i, ["G", [["S", ["("]], ["C", a, b], ["S", [")"]]]]
        if w in ("over", "atop", "choose", "above"):
            return i, ["infix", "line" if w in ("over", "above") else "noline"]
        if w == "sqrt":
            (o,), i = args(t, i, "o")
            i, a = s.arg(t, i)
            return i, ["R", s.seq(o) if o else None, a]
        if w == "root":
            m = re.compile(r"(.*?)\\of", re.S).match(t, i)
            if not m:
                raise Unknown("root")
            j, a = s.arg(t, m.end())
            return j, ["R", s.seq(m[1]), a]
        if w == "sp":
            j, a = s.arg(t, i)
            return j, ["script", "^", a]
        if w == "sb":
            j, a = s.arg(t, i)
            return j, ["script", "_", a]
        if w in ("overset", "stackrel"):
            i, a = s.arg(t, i)
            i, b = s.arg(t, i)
            return i, ["G", b + [["B", None, a]]]
        if w == "underset":
            i, a = s.arg(t, i)
            i, b = s.arg(t, i)
            return i, ["G", b + [["B", a, None]]]
        if w in ("xrightarrow", "xleftarrow", "xRightarrow", "xlongequal", "xleftrightarrow", "xhookrightarrow", "xmapsto"):
            (o,), i = args(t, i, "o")
            i, a = s.arg(t, i)
            return i, [
                "G",
                [
                    [
                        "S",
                        [
                            {
                                "xrightarrow": "→",
                                "xleftarrow": "←",
                                "xRightarrow": "⇒",
                                "xlongequal": "=",
                                "xleftrightarrow": "↔",
                                "xhookrightarrow": "↪",
                                "xmapsto": "↦",
                            }[w]
                        ],
                    ],
                    ["B", s.seq(o) if o else None, a or None],
                ],
            ]
        if w in ACC:
            i, a = s.arg(t, i)
            return i, ["A", a]
        if w == "not":
            j, a = s.arg(t, i)
            return j, ["N", a]
        if w == "pmod":
            j, a = s.arg(t, i)
            return j, ["G", [["S", list("(mod")]] + a + [["S", [")"]]]]
        if w == "pod":
            j, a = s.arg(t, i)
            return j, ["G", [["S", ["("]]] + a + [["S", [")"]]]]
        if w in ("textcolor", "colorbox", "fcolorbox"):
            (_, _), i = args(t, i, "om")
            if w == "fcolorbox":
                _, i = args(t, i, "m")
            j, a = s.arg(t, i, w != "textcolor")
            return j, ["G", a]
        if w in ("boxed", "fbox", "framebox", "cancel", "bcancel", "xcancel", "sout", "hl", "underline", "uline", "tcbhighmath", "Aboxed"):
            j, a = s.arg(t, i, w in ("fbox", "framebox", "sout", "hl"))
            return j, ["G", [x for x in a if x != ["&"]]]
        if w == "tag":
            (st, a), i = args(t, i, "sm")
            return i, ["T", a, bool(st)]
        if w in ("intertext", "shortintertext"):
            j, a = s.arg(t, i, True)
            return j, ["I", a]
        if w in ("resizebox", "scalebox"):
            _, i = args(t, i, "smm" if w == "resizebox" else "mo")
            j, a = s.arg(t, i, True)
            return j, ["G", a]
        if w == "substack":
            j, a = s.arg(t, i)
            return j, ["G", a]
        if w in STYLE or w == "operatorname":
            if t[i : i + 1] == "*":
                i += 1
            j, a = s.arg(t, i, text or w in TEXT)
            return j, ["G", a]
        if w in ("eqref", "ref", "cref", "Cref", "autoref", "cite", "citep", "citet", "cite", "parencite", "footnote", "footnotemark"):
            _, i = args(t, i, "om" if w != "footnotemark" else "o")
            return i, ["?"]
        if w in (
            "num",
            "SI",
            "si",
            "qty",
            "unit",
            "ang",
            "numrange",
            "SIrange",
            "ce",
            "tikz",
            "includegraphics",
            "begintikz",
            "adjustbox",
            "parbox",
            "raisebox",
            "rotatebox",
            "reflectbox",
            "makebox",
            "vcenter",
            "rule",
            "ding",
            "usym",
            "symbol",
            "char",
            "prescript",
            "sideset",
            "genfrac",
            "tensor",
            "indices",
            "dv",
            "pdv",
            "bra",
            "ket",
            "braket",
            "norm",
            "abs",
            "mathchoice",
            "mathpalette",
            "ooalign",
            "hbox",
            "vbox",
        ):
            raise Unknown("\\" + w)
        if w == "begin":
            (e,), i = args(t, i, "m")
            e = e.strip()
            if e not in MATRIX:
                raise Unknown("env " + e)
            d = 1
            for x in re.compile(r"\\(begin|end)\s*\{" + re.escape(e) + r"\}").finditer(t, i):
                d += 1 if x[1] == "begin" else -1
                if not d:
                    break
            else:
                raise Unknown("env")
            if e in ("array", "subarray", "tabular"):
                _, i = args(t, i, "om")
            elif e.rstrip("*") in ("alignedat", "alignat"):
                _, i = args(t, i, "om")
            elif e in ("aligned", "gathered", "cases", "dcases") or e.endswith("matrix*") or "Nice" in e:
                _, i = args(t, i, "o")
            b = s.seq(t[i : x.start()], e == "tabular")
            a = WRAP.get(e, "")
            o = [["S", chars(a[:1])]] if a[:1].strip() else []
            c = [["S", chars(a[1:])]] if a[1:].strip() else []
            return x.end(), ["G", o + [["M", b]] + c]
        if w == "end":
            raise Unknown("end")
        if w in SYM:
            return i, ["S", chars(SYM[w])]
        raise Unknown("\\" + w)

    def again(s, rest, t, i, text):
        # a macro may end in a command that takes what follows it
        if s.n > 15000:
            raise Unknown("too long")
        x = s.seq(rest, text)
        return i, ["G", x]


def rows(seq):
    """tokens of a tree"""
    out = []

    def go(l):
        for x in l:
            if isinstance(x, str):
                out.append(x)
                continue
            k = x[0]
            if k == "S":
                out.extend(x[1])
            elif k == "G":
                go(x[1])
            elif k in "FC":
                out.append("<" + k)
                go(x[1])
                out.append("/")
                go(x[2])
                out.append(">")
            elif k == "R":
                out.append("<R")
                if x[1]:
                    go(x[1])
                out.append("/")
                go(x[2])
                out.append(">")
            elif k == "B":
                for n, c in ((1, "<_"), (2, "<^")):
                    if x[n] is not None:
                        a = len(out)
                        out.append(c)
                        go(x[n])
                        if len(out) == a + 1:
                            out.pop()
                        else:
                            out.append(">")
            elif k == "A":
                out.append("<A")
                go(x[1])
                out.append(">")
            elif k == "N":
                a = len(out)
                go(x[1])
                if len(out) > a:
                    y = unicodedata.normalize("NFC", out[a] + "\u0338")
                    out[a] = y if len(y) == 1 else out[a]
            elif k == ";":
                out.append(";")
            elif k == "&":
                pass
            elif k == "M":
                a = len(out)
                out.append(";")
                go(x[1])
                out.append(";")
            elif k == "T":
                pass
            elif k == "I":
                out.append(";")
                go(x[1])
                out.append(";")
            elif k == "?":
                raise Unknown("ref")

    go(seq)
    return tidy(out)


def tidy(l):
    o = []
    for x in l:
        if x == ";" and (not o or o[-1] == ";" or o[-1] in ("<F", "<C", "/", "<A", "<_", "<^", "<R")):
            continue
        if x in (">", "/") and o and o[-1] == ";":
            o.pop()
        o.append(x)
    while o and o[-1] == ";":
        o.pop()
    return o


ACCENT = set("^~ˆ˜¯‾_̂→←⃗⃖↔˙¨⃛⃜ˇ˘´`˚⏞⏟⎴⎵⏜⏝̲̄")


def from_mathml(xml):
    r = ET.fromstring(re.sub(r"&(?!#|amp;|lt;|gt;|quot;)", r"&amp;", xml))
    out = []

    def strip(x):
        return x.tag.split("}")[-1]

    def go(x):
        k = strip(x)
        c = list(x)
        if k in ("mi", "mn", "mo", "mtext", "ms"):
            out.extend(y for y in chars(x.text or "") if y not in "\u2061\u2062\u2063\u2064\u200b")
            for y in c:
                go(y)
        elif k in ("mspace", "mphantom", "annotation", "annotation-xml", "maligngroup", "malignmark"):
            pass
        elif k == "mfrac":
            out.append("<C" if x.get("linethickness") in ("0", "0pt") else "<F")
            go(c[0])
            out.append("/")
            go(c[1])
            out.append(">")
        elif k == "msqrt":
            out.append("<R")
            out.append("/")
            [go(y) for y in c]
            out.append(">")
        elif k == "mroot":
            out.append("<R")
            go(c[1])
            out.append("/")
            go(c[0])
            out.append(">")
        elif k in ("msub", "msup", "msubsup", "munder", "mover", "munderover"):
            s = c[1:]
            only = "".join(s[-1].itertext()).strip() if len(s) == 1 else None
            if (
                k in ("munder", "mover")
                and strip(s[0]) == "mo"
                and (s[0].get("stretchy") or x.get("accent") or x.get("accentunder") or sign(only)[:1] in ACCENT or only in ACCENT)
                and len(only) < 3
                and not (only in "→←" and strip(c[0]) == "mo")
            ):
                out.append("<A")
                go(c[0])
                out.append(">")
                return
            go(c[0])
            for y, m in zip(s, {"msub": ["<_"], "munder": ["<_"], "msup": ["<^"], "mover": ["<^"]}.get(k, ["<_", "<^"])):
                a = len(out)
                out.append(m)
                go(y)
                if len(out) == a + 1:
                    out.pop()
                else:
                    out.append(">")
        elif k == "mmultiscripts":
            at = next((n for n, y in enumerate(c) if strip(y) == "mprescripts"), len(c))

            def put(q):
                for n, y in enumerate(q):
                    if strip(y) == "none" or not "".join(y.itertext()).strip():
                        continue
                    out.append("<_" if n % 2 == 0 else "<^")
                    go(y)
                    out.append(">")

            put(c[at + 1 :])
            go(c[0])
            put(c[1:at])
        elif k == "mtable":
            out.append(";")
            for n, y in enumerate(c):
                if n:
                    out.append(";")
                go(y)
            out.append(";")
        else:
            for y in c:
                go(y)

    go(r)
    return tidy(out)
