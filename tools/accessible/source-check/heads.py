"""heads.py JSON...: which rows of the tables of made/heads.py are told as heads, against their truth.json."""

import sys, os, json, collections

right, wrong = collections.Counter(), collections.Counter()
for o in (o for f in sys.argv[1:] for o in json.load(open(f))):
    if o.get("err"):
        print("ERR", o["d"], o["err"])
        continue
    truth = json.load(open(os.path.join(o["d"], "truth.json")))
    if len(truth) != len(o["tabs"]):
        print("other number of tables", o["d"])
        continue
    for t, told in zip(truth, o["tabs"]):
        filled = [[c for c in row if c["t"]] for row in told["rows"]]
        rows = [bool(r) and all(c["r"] == "TH" and c["s"] == "Column" for c in r) for r in filled]
        head = 2 if t["truth"] == "two" else 1
        middle = range(head + t["n"], head + t["n"] + 2) if t["again"] else ()
        want = [i < head or i in middle for i in range(len(rows))]
        kind = {"two": "two rows of heads", "data": "yes | no below spans", "closed": "closed | open over numbers"}[t["truth"]]
        kind += ", line: " + t["how"] + (", again in the middle" if t["again"] else "")
        (right if rows == want else wrong)[kind] += 1
        if rows != want:
            print(
                "  ",
                os.path.basename(o["d"].rstrip("/")),
                "table",
                t["k"] + 1,
                kind,
                "heads",
                [i for i, h in enumerate(rows) if h],
                "for",
                [i for i, h in enumerate(want) if h],
            )
print({k: f"{right[k]} of {right[k] + wrong[k]}" for k in sorted(right | wrong)})
