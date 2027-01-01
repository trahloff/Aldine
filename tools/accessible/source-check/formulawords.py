"""formulawords.py JSON...: the words of each formula against its MathML: letters, digits and signs, each once and in order;
A=300 more of the words, M=20 more examples."""

import re, sys, os, json, collections

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from formulasource import GREEK, sign, from_mathml

SAY = {k: v for k, v in GREEK.items() if k[0].islower() and not k.startswith(("var", "up", "bm"))}
CAP = {k.lower(): v for k, v in GREEK.items() if k[0].isupper()}
FN = dict(
    sine="sin",
    cosine="cos",
    tangent="tan",
    cotangent="cot",
    secant="sec",
    cosecant="csc",
    log="log",
    logarithm="log",
    exponential="exp",
    maximum="max",
    minimum="min",
    supremum="sup",
    infimum="inf",
    limit="lim",
    determinant="det",
    dimension="dim",
    kernel="ker",
    greatest="g",
    arc="arc",
    argument="arg",
    degree="deg",
    probability="Pr",
    modulo="mod",
    squared="2",
    cubed="3",
    square="",
    cube="3",
    half="2",
    third="3",
    quarter="4",
    thirds="3",
    quarters="4",
    one="1",
    two="2",
    three="3",
    natural="ln",
    ell="l",
    micrometers="μm",
    microseconds="μs",
    celsius="C",
    degrees="",
    imaginary="I",
    real="R",
    aleph="א",
    ohm="Ω",
    micro="μ",
    angstrom="Å",
)
VOC = set(
    """capital sub close open paren equals minus plus comma end or to superscript the is script over in than bold of blackboard bar equation fraction dot bracket delta brace less greater prime vertical arrow sum times from star not up slash double subset down root left for semicolon defined mark check given infinity colon approximately set goes such that circle quantity angle percent asterisk variant union and boxed transpose direct intersection row sans-serif integral bullet distributed if degrees product natural isomorphic nabla rows empty about above all with period table partial dagger much-less-than much-greater-than superset case cases value diagram cross exists there select proof new disjoint factorial power below fraktur blank underlined otherwise black implies tensor circled at most least hat tilde vector wide underline overline absolute norm element elements belongs member proportional floor ceiling choose binomial binary equivalent divides turnstile models proves therefore because tends maps mapped dots dot-dot-dot and-so-on ellipsis column columns entry by line label quote ring composed composition convolved direct-sum tensor-product inverse adjoint conjugate complement without minus-plus plus-minus plusminus semidirect join meet similar congruent identical almost everywhere arg circumflex breve acute grave double-dot triple under brace-over brace-under tag nd rd th st matrix matrices determinant end-matrix no nothing any each exactly strictly precedes succeeds dagger section mu-symbol hook harpoon long right both ways single box diamond triangle triangleleft heart club spade lozenge surd reduced planck h-bar estimated true false yes equal as sign much part perpendicular paragraph final asymptotically labelled elementwise spades range dash backslash signum underscore subject hash distribution defines evaluated pushforward only big number perp preferred wedge parallel boxes vee proper restricted curly sun after diagonal implied next five-pointed comment: comment bottom calligraphic clubs contour does model comma typewriter dotless root power sans-serif below above with end multiset a an be it its are into onto with imaginary real hyperbolic natural base log scales has have evaluated""".split()
)
TABLE = re.compile(
    r"a table of \d+ rows?(?: and \d+ columns?)?;?|\b(?:row|line|column|case) \d+:?|\d+ (?:rows|columns|cases|lines)|a (?:\d+ by \d+) (?:matrix|table)|(?:\d+)-?(?:by|×|x)-?(?:\d+) (?:matrix|table)"
)


def toks(alt):
    alt = TABLE.sub(" ", alt or "")
    alt = re.sub(r"hyperbolic (\w+)", lambda m: FN.get(m[1], m[1]) + "h", alt)
    alt = re.sub(r"with plus (\S+) above and minus (\S+) below", r"minus \2 plus \1", alt)
    return [w for w in re.findall(r"[^\s,;]+", alt or "")]


def choices(w):
    """what a told word may stand for: strings of letters and digits; '' where it is a word of our own"""
    o = []
    lit = "".join(c for c in sign(w) if c.isalnum())
    if re.fullmatch(r"\d+:", w) or re.fullmatch(r"\([^()]*\)[.,]?", w):
        o.append("")
    if lit:
        o.append(lit)
    else:
        o.append("")
    v = w.strip(".,:;()").lower()
    if v in SAY:
        o += [SAY[v], CAP[v]]
    if v in FN:
        o.append(FN[v])
    if v in VOC or v.rstrip(".") in VOC:
        o.append("")
    if "-" in v and all(p in VOC or p in FN for p in v.split("-") if p):
        o.append("")
    return list(dict.fromkeys(o))


# a phrase and the signs it stands for; longest first
P = [
    # n choose k has its brackets in "quantity"
    ("end quantity", ")q"),
    ("quantity", "(q"),
    ("curly less than", "≺"),
    ("curly greater than or equal to", "⪰"),
    ("the double integral from", "∬"),
    ("empty-set sign", "∅"),
    ("similar-or-equal sign", "≃"),
    ("arrow with", "→"),
    ("equals a value in", "={"),
    ("a value in", "{"),
    ("with plus", ""),
    ("end sub", ""),
    ("end superscript", ""),
    ("end power", ""),
    ("end script", ""),
    ("superscript", "^"),
    ("to the power", "^"),
    ("to the", "^"),
    ("squared", "^2"),
    ("cubed", "^3"),
    ("sub", "_"),
    ("open paren", "("),
    ("close paren", ")"),
    ("open bracket", "["),
    ("close bracket", "]"),
    ("open brace", "{"),
    ("close brace", "}"),
    ("open angle bracket", "〈"),
    ("close angle bracket", "〉"),
    ("with arrow above", "→"),
    ("square union", "⊔"),
    ("square intersection", "⊓"),
    ("vee", "∨"),
    ("wedge", "∧"),
    ("big vee over", "⋁"),
    ("big vee from", "⋁"),
    ("big wedge from", "⋀"),
    ("divided by", "÷"),
    ("top", "⊤"),
    ("contains", "∋"),
    ("embeds into", "↪"),
    ("the coproduct sign from", "∐"),
    ("the coproduct sign over", "∐"),
    ("is of the same order as", "≍"),
    ("double arrow", "⇒"),
    ("star sign", "*"),
    ("circle sign", "∘"),
    ("is less than or similar to", "≲"),
    ("is greater than or similar to", "≳"),
    ("double left right arrow", "⇔"),
    ("the double integral over", "∬"),
    ("the double integral from", "∬"),
    ("the contour integral over", "∮"),
    ("the contour integral from", "∮"),
    ("the surface integral over", "∮"),
    ("turnstile", "⊢"),
    ("models", "⊨"),
    ("precedes", "≺"),
    ("succeeds or equals", "⪰"),
    ("is not a subset of or equal to", "⊈"),
    ("times sign", "×"),
    ("divides", "|"),
    ("is parallel to", "‖"),
    ("is perpendicular to", "⊥"),
    ("perpendicular sign", "⊥"),
    ("with arrow above", "→"),
    ("with a dot above", "˙"),
    ("much-less-than sign", "≪"),
    ("much-greater-than sign", "≫"),
    ("parallel sign", "‖"),
    ("sub parallel", "‖"),
    ("tilde sign", "~"),
    ("scales as", "~"),
    ("double prime", "″"),
    ("triple prime", "‴"),
    ("double factorial", "!!"),
    ("with dot above", "¨"),
    ("dot sub", "¨"),
    ("dot superscript", "¨"),
    ("the union of", "⋃"),
    ("the intersection of", "⋂"),
    ("is equivalent to", "≡"),
    ("wedge over", "⋀"),
    ("the wedge", "⋀"),
    ("the and over", "⋀"),
    ("the or over", "⋁"),
    ("the big circled plus over", "⨁"),
    ("not less than or equal to", "≰"),
    ("not greater than or equal to", "≱"),
    ("is less than or equal to", "≤"),
    ("less than or equal to", "≤"),
    ("is greater than or equal to", "≥"),
    ("greater than or equal to", "≥"),
    ("much less than", "≪"),
    ("much greater than", "≫"),
    ("is less than or about", "≲"),
    ("less than or about", "≲"),
    ("is greater than or about", "≳"),
    ("greater than or about", "≳"),
    ("less than", "<"),
    ("greater than", ">"),
    ("is not equal to", "≠"),
    ("not equal to", "≠"),
    ("not equals", "≠"),
    ("is not identical to", "≢"),
    ("is not congruent to", "≢"),
    ("is defined as", ":="),
    ("is defined by", ":="),
    ("defined as", ":="),
    ("defines", "=:"),
    ("is equal by definition to", "≜"),
    ("equals by definition", "≜"),
    ("equals", "="),
    ("equal to", "="),
    ("plus or minus", "±"),
    ("minus or plus", "∓"),
    ("plus", "+"),
    ("minus", "−"),
    ("circled times", "⊗"),
    ("tensor", "⊗"),
    ("circled plus", "⊕"),
    ("circled dot", "⊙"),
    ("circled star", "⊛"),
    ("circled minus", "⊖"),
    ("boxed times", "⊠"),
    ("boxed plus", "⊞"),
    ("times", "×"),
    ("dot dot dot", "…"),
    ("not in", "∉"),
    ("is not in", "∉"),
    ("is a subset of or equal to", "⊆"),
    ("subset of or equal to", "⊆"),
    ("is a proper subset of", "⊊"),
    ("is a subset of", "⊂"),
    ("subset of", "⊂"),
    ("is a superset of or equal to", "⊇"),
    ("is a superset of", "⊃"),
    ("the empty set", "∅"),
    ("disjoint union", "⊔"),
    ("the union over", "⋃"),
    ("the union from", "⋃"),
    ("the intersection over", "⋂"),
    ("the intersection from", "⋂"),
    ("union", "∪"),
    ("intersection", "∩"),
    ("the sum over", "∑"),
    ("the sum from", "∑"),
    ("the sum of", "∑"),
    ("the product over", "∏"),
    ("the product from", "∏"),
    ("the product of", "∏"),
    ("the direct sum over", "⨁"),
    ("the direct sum from", "⨁"),
    ("direct sum", "⊕"),
    ("the integral from", "∫"),
    ("the integral over", "∫"),
    ("the integral of", "∫"),
    ("integral", "∫"),
    ("infinity", "∞"),
    ("partial", "∂"),
    ("nabla", "∇"),
    ("the gradient of", "∇"),
    ("there exists", "∃"),
    ("for all", "∀"),
    ("if and only if", "⇔"),
    ("implies", "⇒"),
    ("is approximately equal to", "≃"),
    ("approximately", "≈"),
    ("is isomorphic to", "≅"),
    ("is distributed as", "~"),
    ("is similar to", "~"),
    ("similar to", "~"),
    ("is congruent to", "≡"),
    ("is identical to", "≡"),
    ("is equivalent to", "≡"),
    ("is proportional to", "∝"),
    ("proportional to", "∝"),
    ("maps to", "↦"),
    ("goes to", "→"),
    ("tends to", "→"),
    ("left right arrow", "↔"),
    ("double right arrow", "⇒"),
    ("right arrow", "→"),
    ("left arrow", "←"),
    ("up arrow", "↑"),
    ("down arrow", "↓"),
    ("double vertical bar", "‖"),
    ("the norm of", "‖"),
    ("vertical bar", "|"),
    ("such that", "|"),
    ("given", "|"),
    ("prime", "′"),
    ("percent", "%"),
    ("slash", "/s"),
    ("end of proof", "□"),
    ("transpose", "⊤"),
    ("check mark", "✓"),
    ("bullet", "·"),
    ("dot", "·"),
    ("hash", "#"),
    ("set minus", "\\"),
    ("without", "\\"),
    ("backslash", "\\"),
    ("circle", "∘"),
    ("composed with", "∘"),
    ("semicolon", "；"),
    ("is asymptotically equal to", "~"),
    ("asymptotically equal to", "~"),
    ("big o", "O"),
    ("h bar", "ℏ"),
    ("reduced planck", "ℏ"),
    ("element-wise times", "⊙"),
    ("elementwise times", "⊙"),
    ("number of", "#"),
    ("number sign", "#"),
    ("over", "/s"),
    ("from", "="),
    ("by", "×"),
    ("about", "~"),
    ("ring", "∘"),
    ("contour integral", "∮"),
    ("signum", "sgn"),
    ("is a member of", "∈"),
    ("the big union over", "⋃"),
    ("the big wedge over", "⋀"),
    ("the big vee over", "⋁"),
    ("comma", ","),
    ("colon", ":"),
    ("star", "*"),
    ("asterisk", "*"),
    ("double dagger", "‡"),
    ("dagger", "†"),
    ("factorial", "!"),
    ("and", "∧"),
    ("or", "∨"),
    ("in", "∈"),
    ("to", "→"),
]
R = re.compile("|".join(r"(?<![\w-])" + re.escape(a) + r"(?![\w-])" for a, _ in sorted(P, key=lambda x: -len(x[0]))))
M = dict(P)
ALSO = {
    "(q": ["("],
    ")q": [")"],
    "∬": ["∫∫"],
    "|": [":", "∣", "；", "suchthat", "given", "st"],
    "∨": ["or", "⋁"],
    "∧": ["and", "⋀"],
    "⇔": ["ifandonlyif", "iff"],
    "∈": ["in"],
    "→": ["to"],
    "″": ["′′"],
    "!!": ["!!"],
    "/s": ["÷"],
    "~": ["≈", "≃", "∝"],
    "≡": ["≅", "=", "~"],
    "‴": ["′′′"],
    ":=": ["≜", "≔", ":="],
    "⊤": ["T", "t", "′"],
    "=": ["~", "≃", "≅"],
    "∘": ["°", "◯", "○"],
    "*": ["∗", "⋆"],
    "′": ["*"],
    "∀": [",", "forall"],
    "≃": ["≈", "~"],
    "sgn": ["sgn", "sign"],
}
KNOWN = {s for _, s in P}
SOFT = {
    "(q",
    ")q",
    "¨",
    "∀",
    "⇔",
    "sgn",
    "O",
    "#",
    "⋃",
    "⋀",
    "⋁",
    "；",
    "∈",
    "→",
    "∧",
    "∨",
    "·",
    ",",
    ":",
    ";s",
    "*",
    "∘",
    "+",
    "−",
    "|",
    "′",
    "=",
    "~",
    "⊤",
    "≈",
    "×",
    "<",
    ">",
    "\\",
    "∪",
    "∩",
    "⊕",
    "⊗",
    "∫",
    "∂",
    "□",
    "/s",
    "%",
    "∑",
}
BIG = set("∑∏∫∬∮⋃⋂⨁⨂⋁⋀∐")


def under(S, i):
    if i and (S[i - 1] in BIG or S[i - 1] in "→=⇒"):
        return True
    return any(
        "".join(S[max(0, i - len(w)) : i]).endswith(w)
        for w in ("max", "min", "sup", "inf", "lim", "log", "gcd", "argmax", "argmin", "Pr", "det")
    )


def source(tokens):
    o = []
    stack = []
    for i, x in enumerate(tokens):
        if x in ("<F", "<C", "<R", "<_", "<^", "<A"):
            stack.append(x)
            if x in ("<_", "<^"):
                o.append(x[1])
            continue
        if x == ">":
            stack and stack.pop()
            continue
        if x == "/" and stack and stack[-1] in ("<F", "<C", "<R"):
            continue
        if x == ";":
            continue
        if x == "/":
            x = "/s"
        if x == ">s":
            x = ">"
        if x == ":" and False:
            pass
        if len(x) == 1 and x.isalnum() or x in KNOWN or x in "()[]{}":
            o.append(x)
    # := in one
    p = []
    for x in o:
        if x == "=" and p[-1:] == [":"]:
            p[-1] = ":="
            continue
        p.append(x)
    return p


ONE = re.compile(r"⟦[^⟧]*⟧|[,;]|[^\s,;⟦]+")


def words(alt):
    alt = TABLE.sub(" ", alt or "")
    alt = re.sub(r"with plus (\S+) above and minus (\S+) below", r"minus \2 plus \1", alt)
    return ONE.findall(R.sub(lambda m: f" ⟦{M[m[0]]}⟧ ", alt))


def more_letters(w):
    if re.fullmatch(r"\([^()]+\)\.?", w):
        return ["".join(c for c in sign(w.rstrip(".")) if not c.isspace() and c != "."), ""]
    if w.endswith("-th"):
        return [sign("".join(c for c in w[:-3] if c.isalnum())), ""] + choices(w[:-3])
    if w in ("-", "−"):
        return ["", "−"]
    c = choices(w)
    x = [y.replace("-", "−") for y in [sign(w)] if re.search(r"\w[-−_/.:]\w", w)]
    o = []
    for y in x:
        o.append("".join(z for z in y if z.isalnum() or z in "−"))
        o.append(y)
    return c + o


def match(tokens, alt):
    S = source(tokens)
    A = words(alt)
    n, m = len(S), len(A)
    if n * m > 250000:
        return None
    best = [{} for _ in range(m + 1)]
    best[0][0] = (0, None)

    def dear(i):
        # the words have other ways for these
        return 0 if S[i] == "^" else 0.3 if S[i] == "_" and under(S, i) else 0.6 if S[i] in "()[]{}" and False else 1

    for j, w in enumerate(A):
        cur, nx = best[j], best[j + 1]
        q = w[1:-1] if w[0] == "⟦" else None
        ch = [q] if q else ["", w if w == "," else "；"] if w in ",;" else more_letters(w)
        for i in range(min(cur), n):
            if i in cur:
                c = cur[i][0] + dear(i)
                if i + 1 not in cur or cur[i + 1][0] > c:
                    cur[i + 1] = (c, (j, i, "lost"))
        for i, (c, _) in list(cur.items()):

            def put(k, d, h):
                if k not in nx or nx[k][0] > d:
                    nx[k] = (d, (j, i, h))

            if q == "":
                put(i, c, "ok")
            elif q:
                for y in [q] + ALSO.get(q, []):
                    if i < n and S[i] == y:
                        put(i + 1, c, "ok")
                    elif len(y) > 1 and S[i : i + len(y)] == list(y):
                        put(i + len(y), c, "ok")
                put(i, c + (0.4 if q in SOFT else 1), "more")
            else:
                for x in ch:
                    if x == "":
                        put(i, c, "ok")
                    elif S[i : i + len(x)] == list(x):
                        put(i + len(x), c, "ok")
                put(i, c + 1, "more")
    cur = best[m]
    for i in range(min(cur), n):
        if i in cur:
            c = cur[i][0] + dear(i)
            if i + 1 not in cur or cur[i + 1][0] > c:
                cur[i + 1] = (c, (m, i, "lost"))
    j, i = m, n
    lost = []
    more = []
    while (j, i) != (0, 0):
        _, (pj, pi, h) = best[j][i]
        if h == "lost":
            if not (S[i - 1] == "_" and under(S, i - 1)):
                lost.append(S[i - 1])
        elif h == "more" and A[j - 1] not in ("⟦→⟧", "⟦∈⟧", "⟦∧⟧", "⟦∨⟧", "⟦(q⟧", "⟦)q⟧", "⟦×⟧", "⟦/s⟧", "⟦=⟧", "⟦~⟧", "⟦O⟧", "⟦¨⟧"):
            more.append(A[j - 1])
        j, i = pj, pi
    # x prime sub i, or x sub i prime: either order
    for d in "′*⊤†+−~":
        while d in lost and f"⟦{d}⟧" in more:
            lost.remove(d)
            more.remove(f"⟦{d}⟧")
    # a comma or a colon between two parts is a pause
    # {x_i}, for i from 1 to N: as its words have it
    if ", for " in alt and " from " in alt and "_" in lost:
        lost.remove("_")
    lost = [x for x in lost if x not in (",", "；", "^")]
    return lost[::-1], more[::-1]


SINGLE = re.compile(r"(?<![\w.'-])([A-Z])(?![\w'.-])")


def capitals(alt):
    """single capital letters without the word, and the word without one"""
    w = re.findall(r"[^\s,;]+", alt or "")
    o = []
    for i, x in enumerate(w):
        if re.fullmatch("[A-Z]", x) and (not i or w[i - 1] != "capital"):
            o.append(x)
        if x == "capital" and not (i + 1 < len(w) and (re.match("[A-Z]", w[i + 1]) or w[i + 1].rstrip(".") in SAYS)):
            o.append("capital")
    return o


SAYS = set(SAY)


def main(files):
    C = collections.Counter()
    L = collections.defaultdict(list)
    E = collections.Counter()
    for f in files:
        for o in json.load(open(f)):
            n = os.path.basename(o["d"].rstrip("/."))
            for x in o.get("F", []):
                if not x["m"]:
                    continue
                r = match(from_mathml(x["m"]), x["alt"])
                C["formulas"] += 1
                if r is None:
                    C["too long"] += 1
                    continue
                lost, more = r
                more = more + ["CAP " + c for c in capitals(x["alt"])]
                if not lost and not more:
                    C["alike"] += 1
                    continue
                k = "lost" if lost and not more else "more" if more and not lost else "both"
                C[k] += 1
                for w in more:
                    E["+" + w] += 1
                for w in lost:
                    E["-" + w] += 1
                L[k].append((n, x["p"][:1], lost[:8], more[:8], x["alt"][: int(os.environ.get("A", "170"))]))
    print(dict(C))
    print(E.most_common(60))
    N = int(os.environ.get("M", "6"))
    for k, l in L.items():
        print("##", k, len(l), len({x[0] for x in l}))
        seen = collections.Counter()
        for x in l:
            seen[x[0]] += 1
            if seen[x[0]] > 2 or sum(seen.values()) > N * 4:
                continue
            print("  ", *x)


if __name__ == "__main__":
    main(sys.argv[1:])
