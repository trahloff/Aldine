/** What is told of formulas and pictures in German: tongue.js. The words are those MathCAT has where it says the same, and those of a lecture where it does not. */
const FACES = { mirrored: 'gespiegelt', capital: 'groß', bold: 'fett', script: 'kalligrafisch', handwritten: 'in Schreibschrift', fraktur: 'Fraktur', blackboard: 'mit Doppelstrich', variant: 'Variante', 'sans-serif': 'serifenlos', typewriter: 'Schreibmaschine', upright: 'aufrecht', calligraphic: 'kalligrafisch', italic: 'kursiv', final: 'Schluss-' };
const GREEK = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'omicron', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega'];
const DIE = /^(?:direkte )?(?:Summe|Vereinigung|disjunkte|eckige)|^vereinigt/;
const NOUNS = { 'vereinigt mit': 'die Vereinigung', 'geschnitten mit': 'der Durchschnitt', 'disjunkt vereinigt mit': 'die disjunkte Vereinigung', und: 'das Und', oder: 'das Oder', Limes: 'der Limes', 'Limes superior': 'der Limes superior', 'Limes inferior': 'der Limes inferior', 'direkter Limes': 'der direkte Limes', 'inverser Limes': 'der inverse Limes', 'eingekreister Punkt': 'das Produkt mit eingekreistem Punkt', 'eckiger Durchschnitt': 'der eckige Durchschnitt', Tensor: 'das Tensorprodukt' };

/** The marks of a legend: what they are with "ein", and the ending of what stands before them. */
const SHAPES = { line: ['Linie', 'e', 'einer'], square: ['Quadrat', 'es', 'einem'], rectangle: ['Rechteck', 'es', 'einem'], circle: ['Kreis', 'er', 'einem'], triangle: ['Dreieck', 'es', 'einem'], diamond: ['Raute', 'e', 'einer'], 'check mark': ['Häkchen', 'es', 'einem'], cross: ['Kreuz', 'es', 'einem'] };
const COLOURS = { red: 'rot', orange: 'orangefarben', yellow: 'gelb', green: 'grün', turquoise: 'türkis', blue: 'blau', purple: 'violett', pink: 'pinkfarben', brown: 'braun' };
const LOOKS = { dashed: 'gestrichelt', dotted: 'gepunktet', 'dash-dotted': 'strichpunktiert', open: 'offen' };

module.exports = {
  /** "dark red dashed line with an open circle" by its parts: { shade, colour, looks, shape, mark }, the mark being such parts again. */
  key: ({ shade, colour, looks, shape, mark }) => {
    const [noun, ending] = SHAPES[shape];
    const inner = mark && `mit ${SHAPES[mark.shape][2]} ${mark.looks.map((l) => `${LOOKS[l]}en `).join('')}${SHAPES[mark.shape][0]}`;
    return [colour && `${{ light: 'hell', dark: 'dunkel' }[shade] || ''}${COLOURS[colour]}${ending}`, ...looks.map((l) => LOOKS[l] + ending), noun, inner].filter(Boolean).join(' ');
  },
  greek: (word) => ({ mu: 'Mü', nu: 'Nü', upsilon: 'Ypsilon' }[word] || (GREEK.includes(word) ? word[0].toUpperCase() + word.slice(1) : null)),
  letter: (name, faces) => [...faces.filter((f) => !/^(?:blackboard|handwritten)$/.test(f)).map((f) => FACES[f]), name, ...faces.filter((f) => /^(?:blackboard|handwritten)$/.test(f)).map((f) => FACES[f])].join(' '),
  withArticle: (noun) => NOUNS[noun] || `${DIE.test(noun) ? 'die' : 'das'} ${noun}`,
  /** The article behind a word: "von der Summe", "gleich dem Integral". */
  joined: (word, noun) => {
    if (!/^(?:von|gleich|aus|mit|nach|zu)$/.test(word)) return null;
    const [, article, rest] = /^(d(?:er|ie|as)) (.*)$/s.exec(noun) || [];
    const other = article && `${article === 'die' ? 'der' : 'dem'} ${rest.replace(/^(\p{Ll}+e) /u, '$1n ')}`;
    return other && `${word} ${other}`.replace('von dem ', 'vom ').replace('zu dem ', 'zum ');
  },
  /** What the web page and the links of the PDF say by themselves. */
  page: { contents: 'Inhalt', skip: 'Zum Text springen', notes: 'Anmerkungen', note: 'Anmerkung', noteOf: (label) => `Anmerkung ${label}`, mark: 'Zeichen', back: 'Zurück zum Text', cited: (i, n) => `Zurück zur Zitatstelle ${i} von ${n}`, formula: 'Formel', code: 'Code', table: 'Tabelle', scrolls: (name) => `${name}, scrollfähig`, description: 'Beschreibung des Bildes', untitled: 'Ohne Titel', field: 'Feld', linkTo: 'Link zu', link: 'Link', here: 'Ziel in diesem Dokument' },
  /** An arrow of a diagram that looks two ways: dashed and hooked. */
  drawn: { arrow: 'Pfeil', line: 'Linie', from: 'von', and: 'und', dashed: 'gestrichelt', dotted: 'gepunktet', hooked: 'mit Haken', 'two-headed': 'mit zwei Spitzen', tailed: 'mit Schaft', double: 'doppelt', 'two-way': 'in beide Richtungen', wavy: 'gewellt', 'maps-to': 'mit Querstrich' },
  /** What MathCAT has the name of another sign for, or none: tongue.js. */
  misnamed: { letters: /[ℬℰℱℋℐℒℳℛℊℯℴℓ\u{1D49C}-\u{1D503}\u{1D400}-\u{1D433}\u{1D468}-\u{1D49B}\u{1D6A8}-\u{1D6E1}\u{1D71C}-\u{1D755}ℍℙ\u{1D538}-\u{1D56B}\u{1D7D8}-\u{1D7E1}]/u, signs: /[\\⊤⨁⨂⪯⪰↦⟨⟩¨]/u, isOver: true },
  tends: 'geht gegen',
  saysTimes: true,
  limits: { and: 'und', over: 'über', from: 'von', to: 'bis', as: 'für', goesTo: 'gegen', above: 'oberhalb von' },
  /** Behind how often a label stands there: (3 times). */
  sign: 'Zeichen',
  times: 'mal',
  /** How a sign is called that stands by itself, (∪, ∩). */
  alone: { union: 'Vereinigung', intersection: 'Durchschnitt', 'disjoint union': 'disjunkte Vereinigung', equals: 'Gleichheitszeichen', 'composed with': 'Verknüpfung' },
  root: (degree) => `${degree}-te Wurzel aus`,
  negated: (said) => (/^(?:ist|wird|liegt) /.test(said) ? said.replace(' ', ' nicht ') : `nicht ${said}`),
  /** "finer than", without its "is". */
  withoutIs: (said) => said.replace(/^(?:ist|wird) /, ''),
  micro: (unit) => `Mikro${unit.toLowerCase()}`,
  ordinal: (word) => `${word}-te`,
  /** Units behind a number, one and many. */
  units: { meter: ['Meter', 'Meter'], second: ['Sekunde', 'Sekunden'], gram: ['Gramm', 'Gramm'], kelvin: ['Kelvin', 'Kelvin'], ampere: ['Ampere', 'Ampere'], volt: ['Volt', 'Volt'], watt: ['Watt', 'Watt'], joule: ['Joule', 'Joule'], newton: ['Newton', 'Newton'], tesla: ['Tesla', 'Tesla'], coulomb: ['Coulomb', 'Coulomb'], farad: ['Farad', 'Farad'], henry: ['Henry', 'Henry'], liter: ['Liter', 'Liter'], hertz: ['Hertz', 'Hertz'], pascal: ['Pascal', 'Pascal'], electronvolt: ['Elektronenvolt', 'Elektronenvolt'], mole: ['Mol', 'Mol'], parsec: ['Parsec', 'Parsec'], year: ['Jahr', 'Jahre'], radian: ['Radiant', 'Radiant'], steradian: ['Steradiant', 'Steradiant'], jansky: ['Jansky', 'Jansky'], erg: ['Erg', 'Erg'], hour: ['Stunde', 'Stunden'], minute: ['Minute', 'Minuten'], arcsecond: ['Bogensekunde', 'Bogensekunden'], arcminute: ['Bogenminute', 'Bogenminuten'], ohm: ['Ohm', 'Ohm'], barn: ['Barn', 'Barn'] },
  prefixed: (prefix, unit) => (prefix ? ({ hecto: 'Hekto', deci: 'Dezi', centi: 'Zenti', micro: 'Mikro', pico: 'Piko' }[prefix] || prefix[0].toUpperCase() + prefix.slice(1)) + unit.toLowerCase() : unit),
  per: (unit) => `pro ${unit}`,
  words: `
equals|gleich
is equal to|gleich
plus|plus
minus|minus
plus or minus|plus minus
minus or plus|minus plus
times|mal
cross|Kreuz
dot|Punkt
star|Stern
divided by|geteilt durch
over|durch
slash|Schrägstrich
backslash|umgekehrter Schrägstrich
double slash|doppelter Schrägstrich
double backslash|doppelter umgekehrter Schrägstrich
is less than|kleiner als
is greater than|größer als
less than|kleiner als
greater than|größer als
is less than or equal to|kleiner oder gleich
is greater than or equal to|größer oder gleich
less than or equal to|kleiner oder gleich
greater than or equal to|größer oder gleich
is not equal to|ungleich
is not less than|nicht kleiner als
is not greater than|nicht größer als
is approximately|ungefähr
is about|ungefähr
approximately|ungefähr
is approximately equal to|ungefähr gleich
is approximately or equal to|ungefähr oder gleich
is identical to|identisch mit
is equivalent to|äquivalent zu
is equivalent or isomorphic to|äquivalent oder isomorph zu
is conjugate to|konjugiert zu
is similar to|ähnlich zu
is similar or equal to|ähnlich oder gleich
is congruent to|kongruent zu
is isomorphic to|isomorph zu
is prime|ist prim
annuity symbol|Annuitätszeichen
candrabindu|Candrabindu
corner|Ecke
turned comma|umgedrehtes Komma
bridge|Brücke
hook|Haken
curved arrow|gebogener Pfeil
double vertical bar double left turnstile|doppelter senkrechter Strich mit doppeltem Turnstile nach links
integral with square|Integral mit Quadrat
open angle bracket with bar|spitze Klammer mit Strich auf
close angle bracket with bar|spitze Klammer mit Strich zu
circle with horizontal bar|Kreis mit waagerechtem Strich
integral with double stroke|Integral mit doppeltem Strich
big double wedge|großer doppelter Keil
big double vee|großer doppelter umgekehrter Keil
clockwise contour integral|Kurvenintegral im Uhrzeigersinn
anticlockwise contour integral|Kurvenintegral gegen den Uhrzeigersinn
fat semicolon|fettes Semikolon
barred left tack|gestrichener Reißnagel nach links
left multimap|Multiabbildung nach links
left double arrow|Doppelpfeil nach links
cent sign|Centzeichen
dotless i|i ohne Punkt
dotless j|j ohne Punkt
stroke|Querstrich
turned Y|umgedrehtes Y
precedes or is similar to|liegt vor oder ist ähnlich zu
succeeds or is similar to|liegt nach oder ist ähnlich zu
union with dot|Vereinigung mit Punkt
and is prime|und ist prim
is left adjoint to|linksadjungiert zu
derives and is|leitet ab und ist
derived from|abgeleitet aus
is proportional to|proportional zu
is asymptotically equal to|asymptotisch gleich
is asymptotically equivalent to|asymptotisch äquivalent zu
is distributed as|verteilt wie
is indifferent to|gleich gut wie
is distributed as, or similar to,|verteilt wie, oder ähnlich zu,
scales as|skaliert wie
is up to constants at most|bis auf Konstanten höchstens
is up to constants at least|bis auf Konstanten mindestens
is up to constants equal to|bis auf Konstanten gleich
is much less than|viel kleiner als
is much greater than|viel größer als
much less than|viel kleiner als
much greater than|viel größer als
is very much less than|sehr viel kleiner als
is very much greater than|sehr viel größer als
is absolutely continuous with respect to|absolut stetig bezüglich
is way below|weit unter
is less than or about|kleiner oder ungefähr gleich
is greater than or about|größer oder ungefähr gleich
is less than or greater than|kleiner oder größer als
is greater than or less than|größer oder kleiner als
is less than equal to or greater than|kleiner, gleich oder größer als
is greater than equal to or less than|größer, gleich oder kleiner als
less than above double line equal above greater than|kleiner über Gleichheitszeichen über größer
greater than above double line equal above less than|größer über Gleichheitszeichen über kleiner
is less than with dot|kleiner als mit Punkt
is greater than with dot|größer als mit Punkt
is less than, not equal to|kleiner und nicht gleich
is greater than, not equal to|größer und nicht gleich
is less than but not equal to|kleiner, aber nicht gleich
is greater than but not equal to|größer, aber nicht gleich
is less than but not equivalent to|kleiner, aber nicht äquivalent zu
is greater than but not equivalent to|größer, aber nicht äquivalent zu
is less than and not approximate|kleiner und nicht ungefähr gleich
is greater than and not approximate|größer und nicht ungefähr gleich
slanted equal to or less than|schräges Gleich oder kleiner als
slanted equal to or greater than|schräges Gleich oder größer als
is less than or equal to, with a dot,|kleiner oder gleich, mit Punkt,
is greater than or equal to, with a dot,|größer oder gleich, mit Punkt,
curly greater than|geschwungenes Größer
curly less than|geschwungenes Kleiner
curly greater than or equal to|geschwungenes Größer oder gleich
curly less than or equal to|geschwungenes Kleiner oder gleich
is preferred to|wird vorgezogen
is less preferred than|wird weniger bevorzugt als
is at least as preferred as|wird mindestens so bevorzugt wie
is at most as preferred as|wird höchstens so bevorzugt wie
is better than|besser als
is worse than|schlechter als
is at least as good as|mindestens so gut wie
is at most as good as|höchstens so gut wie
dominates|dominiert
is dominated by|wird dominiert von
strictly dominates|dominiert strikt
is strictly dominated by|wird strikt dominiert von
majorizes|majorisiert
is majorized by|wird majorisiert von
is finer than|feiner als
is coarser than|gröber als
is finer than or equal to|feiner oder gleich
is coarser than or equal to|gröber oder gleich
precedes, with a dot,|liegt vor, mit Punkt,
succeeds, with a dot,|liegt nach, mit Punkt,
is covered by|wird überdeckt von
covers|überdeckt
is strictly majorized by|wird streng majorisiert von
strictly majorizes|majorisiert streng
precedes|liegt vor
succeeds|liegt nach
precedes or equals|liegt vor oder ist gleich
succeeds or equals|liegt nach oder ist gleich
does not precede|liegt nicht vor
does not succeed|liegt nicht nach
precedes or is about|liegt vor oder ist ungefähr
succeeds or is about|liegt nach oder ist ungefähr
precedes but is not equal to|liegt vor, aber ist nicht gleich
succeeds but is not equal to|liegt nach, aber ist nicht gleich
precedes, not equal to,|liegt vor, nicht gleich,
succeeds, not equal to,|liegt nach, nicht gleich,
precedes but is not equivalent to|liegt vor, aber ist nicht äquivalent zu
succeeds but is not equivalent to|liegt nach, aber ist nicht äquivalent zu
precedes above not almost equal to|liegt vor über nicht ungefähr gleich
succeeds above not almost equal to|liegt nach über nicht ungefähr gleich
equals or precedes|gleich oder liegt vor
equals or succeeds|gleich oder liegt nach
is an elementary submodel of|ist elementares Untermodell von
is of the same order as|ist von gleicher Ordnung wie
is defined as|definiert als
defines|definiert
corresponds to|entspricht
is geometrically equal to|geometrisch gleich
is approximately equal to or the image of|ungefähr gleich oder das Bild von
is the image of or approximately equal to|ist das Bild von oder ungefähr gleich
equals, with a dot above,|gleich, mit Punkt darüber,
equals, with a dot below,|gleich, mit Punkt darunter,
equals, with a ring above,|gleich, mit Ring darüber,
equals, with a ring in it,|gleich, mit Ring darin,
equals, with a v above,|gleich, mit v darüber,
equals, with an arc above,|gleich, mit Bogen darüber,
equals, with a star above,|gleich, mit Stern darüber,
equals, with a tilde above,|gleich, mit Tilde darüber,
equals, with a bump,|gleich, mit Höcker,
equals, with two bumps,|gleich, mit zwei Höckern,
equals sign with tilde|Gleichheitszeichen mit Tilde
similar-or-equal sign|Ähnlich-oder-gleich-Zeichen
is congruent, not equal to,|kongruent, nicht gleich,
reversed tilde|umgekehrte Tilde
reversed tilde equals|umgekehrte Tilde mit Gleich
reversed similar to|umgekehrt ähnlich zu
reversed similar or equal to|umgekehrt ähnlich oder gleich
minus over tilde|Minus über Tilde
triple tilde|dreifache Tilde
is transverse to|transversal zu
is not perpendicular to|nicht senkrecht zu
is perpendicular to|senkrecht zu
perpendicular to|senkrecht zu
perpendicular|senkrecht
perpendicular sign|Senkrecht-Zeichen
perp|senkrecht
is singular to|singulär zu
is parallel to|parallel zu
is not parallel to|nicht parallel zu
parallel to|parallel zu
parallel|parallel
equal and parallel to|gleich und parallel zu
exactly divides|teilt genau
divides|teilt
does not divide|teilt nicht
is independent of|unabhängig von
is not independent of|nicht unabhängig von
converges weakly to|konvergiert schwach gegen
converges in distribution to|konvergiert in Verteilung gegen
is a subgroup of|ist Untergruppe von
is a normal subgroup of|ist Normalteiler von
is a partition of|ist Partition von
satisfies|erfüllt
supports|stützt
does not satisfy|erfüllt nicht
does not support|stützt nicht
forces|erzwingt
does not force|erzwingt nicht
proves|beweist
does not prove|beweist nicht
models|erfüllt
does not model|erfüllt nicht
asserts|behauptet
between|zwischen
in|in
not in|nicht in
contains|enthält
does not contain|enthält nicht
is a subset of|Teilmenge von
is a subset of or equal to|Teilmenge von oder gleich
is a superset of|Obermenge von
is a superset of or equal to|Obermenge von oder gleich
is a proper subset of|echte Teilmenge von
is a proper superset of|echte Obermenge von
is not a subset of|nicht Teilmenge von
is not a subset of or equal to|weder Teilmenge von noch gleich
is not a superset of|nicht Obermenge von
is not a superset of or equal to|weder Obermenge von noch gleich
double subset|doppelte Teilmenge
double superset|doppelte Obermenge
square subset|eckige Teilmenge
square superset|eckige Obermenge
square subset or equal|eckige Teilmenge oder gleich
square superset or equal|eckige Obermenge oder gleich
square subset, not equal|eckige Teilmenge, nicht gleich
square superset, not equal|eckige Obermenge, nicht gleich
union|vereinigt mit
intersection|geschnitten mit
the union of|die Vereinigung von
the intersection of|der Durchschnitt von
double intersection|doppelter Durchschnitt
double union|doppelte Vereinigung
intersection with dot|Durchschnitt mit Punkt
disjoint union|disjunkt vereinigt mit
square union|eckige Vereinigung
square intersection|eckiger Durchschnitt
double square union|doppelte eckige Vereinigung
double square intersection|doppelter eckiger Durchschnitt
set minus|ohne
the empty set|die leere Menge
and|und
or|oder
not|nicht
double wedge|doppelter Keil
double vee|doppelter umgekehrter Keil
double barred wedge|doppelt gestrichener Keil
wedge with a dot|Keil mit Punkt
vee with a dot|umgekehrter Keil mit Punkt
curly wedge|geschwungener Keil
curly vee|geschwungener umgekehrter Keil
nand|Nicht-und
wedge|Keil
vee|umgekehrter Keil
exclusive or|exklusives Oder
reversed not|umgekehrtes Nicht
for all|für alle
there exists|existiert
there exists a unique|existiert genau ein
there is no|existiert kein
therefore|also
because|weil
where|wobei
such that|mit
given|gegeben
bottom|Bottom
top|Top
implies|impliziert
does not imply|impliziert nicht
is implied by|folgt aus
if and only if|genau dann wenn
not if and only if|nicht genau dann wenn
strictly implies|impliziert strikt
is strictly implied by|wird strikt impliziert von
linear implication|lineare Implikation
complement|Komplement
to|nach
does not converge weakly to|konvergiert nicht schwach gegen
does not go to|geht nicht zu
the number of|die Anzahl von
is of the order of|ist von der Größenordnung
goes to, as|geht zu, wenn
goes to|geht zu
from above|von oben
from below|von unten
leads to|führt zu
maps to|wird abgebildet auf
maps from|ist Bild von
maps onto|bildet surjektiv ab auf
embeds into|bettet ein in
does not embed into|bettet nicht ein in
restricted to|eingeschränkt auf
in equilibrium with|im Gleichgewicht mit
yields|ergibt
does not yield|ergibt nicht
arrow|Pfeil
right arrow|Pfeil nach rechts
left arrow|Pfeil nach links
up arrow|Pfeil nach oben
down arrow|Pfeil nach unten
left right arrow|Pfeil nach links und rechts
up down arrow|Pfeil nach oben und unten
up right arrow|Pfeil nach rechts oben
up left arrow|Pfeil nach links oben
down right arrow|Pfeil nach rechts unten
down left arrow|Pfeil nach links unten
double arrow|Doppelpfeil nach rechts
right double arrow|Doppelpfeil nach rechts
double left arrow|Doppelpfeil nach links
double up arrow|Doppelpfeil nach oben
double down arrow|Doppelpfeil nach unten
double up down arrow|Doppelpfeil nach oben und unten
double up right arrow|Doppelpfeil nach rechts oben
double down right arrow|Doppelpfeil nach rechts unten
double up left arrow|Doppelpfeil nach links oben
double down left arrow|Doppelpfeil nach links unten
triple right arrow|Dreifachpfeil nach rechts
triple left arrow|Dreifachpfeil nach links
triple up arrow|Dreifachpfeil nach oben
triple down arrow|Dreifachpfeil nach unten
right arrow with stroke|durchgestrichener Pfeil nach rechts
left arrow with stroke|durchgestrichener Pfeil nach links
left right arrow with stroke|durchgestrichener Pfeil nach links und rechts
dashed arrow|gestrichelter Pfeil
dashed right arrow|gestrichelter Pfeil nach rechts
dashed left arrow|gestrichelter Pfeil nach links
dashed up arrow|gestrichelter Pfeil nach oben
dashed down arrow|gestrichelter Pfeil nach unten
hooked arrow|Hakenpfeil
two-headed arrow|Pfeil mit zwei Spitzen
two-headed left arrow|Pfeil nach links mit zwei Spitzen
two-headed up arrow|Pfeil nach oben mit zwei Spitzen
two-headed down arrow|Pfeil nach unten mit zwei Spitzen
maps-to arrow|Abbildungspfeil
equilibrium arrow|Gleichgewichtspfeil
right arrow with tail|Pfeil nach rechts mit Schaft
left arrow with tail|Pfeil nach links mit Schaft
left arrow with hook|Pfeil nach links mit Haken
right arrow with hook|Pfeil nach rechts mit Haken
left arrow with loop|Pfeil nach links mit Schleife
right arrow with loop|Pfeil nach rechts mit Schleife
up right arrow with hook|Pfeil nach rechts oben mit Haken
up left arrow with hook|Pfeil nach links oben mit Haken
down right arrow with hook|Pfeil nach rechts unten mit Haken
down left arrow with hook|Pfeil nach links unten mit Haken
left right wave arrow|Wellenpfeil nach links und rechts
wavy left arrow|Wellenpfeil nach links
wavy right arrow|Wellenpfeil nach rechts
long wavy right arrow|langer Wellenpfeil nach rechts
arrow turning left|Pfeil mit Linksdrehung
arrow turning right|Pfeil mit Rechtsdrehung
down arrow turning left|Pfeil nach unten mit Linksdrehung
down arrow turning right|Pfeil nach unten mit Rechtsdrehung
up arrow with tip left|Pfeil nach oben mit Spitze links
up arrow with tip right|Pfeil nach oben mit Spitze rechts
up arrow from a bar|Pfeil nach oben von einem Balken
down arrow from a bar|Pfeil nach unten von einem Balken
open right arrow|offener Pfeil nach rechts
open left arrow|offener Pfeil nach links
open left right arrow|offener Pfeil nach links und rechts
arrow up right and down left|Pfeil nach rechts oben und links unten
arrow up left and down right|Pfeil nach links oben und rechts unten
clockwise circle arrow|Kreispfeil im Uhrzeigersinn
anticlockwise circle arrow|Kreispfeil gegen den Uhrzeigersinn
two right arrows|zwei Pfeile nach rechts
two left arrows|zwei Pfeile nach links
two up arrows|zwei Pfeile nach oben
two down arrows|zwei Pfeile nach unten
left and right arrows|Pfeile nach links und nach rechts
right and left arrows|Pfeile nach rechts und nach links
up and down arrows|Pfeile nach oben und nach unten
down and up arrows|Pfeile nach unten und nach oben
right harpoon|Harpune nach rechts
left harpoon|Harpune nach links
right harpoon down|untere Harpune nach rechts
left harpoon down|untere Harpune nach links
up harpoon|Harpune nach oben
down harpoon|Harpune nach unten
down harpoon left|linke Harpune nach unten
right and left harpoons|Harpunen nach rechts und links
left and right harpoons|Harpunen nach links und rechts
up and down harpoon|Harpune nach oben und unten
up and down harpoons|Harpunen nach oben und unten
down and up harpoons|Harpunen nach unten und oben
left up right down harpoon|Harpune links oben, rechts unten
left down right up harpoon|Harpune links unten, rechts oben
two left harpoons|zwei Harpunen nach links
two right harpoons|zwei Harpunen nach rechts
two up harpoons|zwei Harpunen nach oben
two down harpoons|zwei Harpunen nach unten
lightning bolt|Blitz
infinity|unendlich
partial|partiell
nabla|Nabla
nabla squared|Nabla Quadrat
sum|Summe
product|Produkt
coproduct|Koprodukt
integral|Integral
contour integral|Kurvenintegral
double integral|Doppelintegral
triple integral|Dreifachintegral
quadruple integral|Vierfachintegral
multiple integral|Mehrfachintegral
surface integral|Oberflächenintegral
volume integral|Volumenintegral
mean integral|Mittelwertintegral
slashed integral|Integral mit Strich
circulation integral|Umlaufintegral
clockwise integral|Integral im Uhrzeigersinn
anticlockwise integral|Integral gegen den Uhrzeigersinn
upper integral|Oberintegral
lower integral|Unterintegral
sum integral|Summenintegral
sum modulo two|Summe modulo zwei
integral with intersection|Integral mit Durchschnitt
integral with union|Integral mit Vereinigung
integral with a times sign|Integral mit Malzeichen
tensor product|Tensorprodukt
direct sum|direkte Summe
tensor|Tensor
composed with|verknüpft mit
concatenated with|verkettet mit
circle|Kreis
equals in distribution|gleich verteilt wie
pushforward|Bildmaß
caret|Zirkumflex
circle sign|Kreiszeichen
elementwise times|elementweise mal
circled dot|eingekreister Punkt
circled plus|eingekreistes Plus
circled minus|eingekreistes Minus
circled times|eingekreistes Mal
circled slash|eingekreister Schrägstrich
circled backslash|eingekreister umgekehrter Schrägstrich
circled star|eingekreister Stern
circled ring|eingekreister Ring
circled dash|eingekreister Strich
circled bar|eingekreister Balken
circled equals|eingekreistes Gleich
circled division|eingekreiste Division
circled less than|eingekreistes Kleiner
circled greater than|eingekreistes Größer
circled|eingekreistes
boxed plus|Plus im Kästchen
boxed minus|Minus im Kästchen
boxed times|Mal im Kästchen
boxed dot|Punkt im Kästchen
boxed star|Stern im Kästchen
boxed slash|Schrägstrich im Kästchen
boxed backslash|umgekehrter Schrägstrich im Kästchen
boxed circle|Kreis im Kästchen
boxed square|Quadrat im Kästchen
box divided in two|zweigeteiltes Kästchen
left semidirect product|linkes semidirektes Produkt
right semidirect product|rechtes semidirektes Produkt
wreath product|Kranzprodukt
shuffle product|Shuffle-Produkt
interior product|inneres Produkt
right interior product|rechtes inneres Produkt
Hermitian conjugate|hermitesch konjugiert
original of|Urbild von
image of|Bild von
multimap|Multiabbildung
double multimap|doppelte Multiabbildung
monus|Monus
dot plus|Plus mit Punkt
minus with a dot below|Minus mit Punkt darunter
times with a dot|Mal mit Punkt
division times|Divisions-Malzeichen
join|Verbund
meet|Infimum
relative to|bezogen auf
convolved with|gefaltet mit
interleaved with|verschachtelt mit
interleaving|Verschachtelung
par|Par
proportion|Verhältnis
dash colon|Gedankenstrich Doppelpunkt
restricted|eingeschränkt
dual|dual
transpose|transponiert
dagger|Dolch
double dagger|Doppeldolch
prime|Strich
double prime|zwei Strich
triple prime|drei Strich
back prime|umgekehrter Strich
reversed prime|umgekehrter Strich
upper shriek|oberes Ausrufezeichen
lower shriek|unteres Ausrufezeichen
hash|Raute
asterisk|Sternchen
bullet|Aufzählungspunkt
root|Wurzel
bar|quer
hat|Dach
check|Hatschek
breve|Breve
vector|Vektor
tilde|Tilde
tilde sign|Tilde-Zeichen
acute|Akut
grave|Gravis
double dot|zwei Punkte
triple dot|drei Punkte
four dots|vier Punkte
ring|Ring
arc|Bogen
indent|Einzug
italic|kursiv
underlined|unterstrichen
underscore|Unterstrich
with stroke|durchgestrichen
factorial|Fakultät
double factorial|doppelte Fakultät
exclamation mark|Ausrufezeichen
question mark|Fragezeichen
percent|Prozent
per mille|Promille
degrees|Grad
degrees Celsius|Grad Celsius
degrees Fahrenheit|Grad Fahrenheit
angle|Winkel
measured angle|gemessener Winkel
spherical angle|sphärischer Winkel
right angle|rechter Winkel
diameter|Durchmesser
diameter or average|Durchmesser oder Mittel
ell|l
h bar|h quer
Weierstrass p|Weierstraß-p
turned G|umgedrehtes G
turned F|umgedrehtes F
eth|Eth
digamma|Digamma
aleph|Aleph
beth|Beth
gimel|Gimel
daleth|Daleth
lambda bar|Lambda quer
mho|Mho
the sum|die Summe
the integers|die ganzen Zahlen
imaginary unit|imaginäre Einheit
imaginary i|imaginäres i
the real part of|der Realteil von
the imaginary part of|der Imaginärteil von
the signum of|das Vorzeichen von
the Legendre symbol of|das Legendre-Symbol von
the Jacobi symbol of|das Jacobi-Symbol von
the Kronecker symbol of|das Kronecker-Symbol von
end symbol|Ende Symbol
the transpose of|die Transponierte von
to the power|hoch
end power|Ende hoch
end power,|Ende hoch,
to the|hoch
squared|Quadrat
cubed|hoch 3
superscript|hochgestellt
end superscript|Ende hochgestellt
left superscript|links hochgestellt
left sub|links Index
sub|Index
mark|Zeichen
envelope|Briefumschlag
open star|offener Stern
end sub|Ende Index
quantity|Ausdruck
end quantity|Ende Ausdruck
choose|über
multichoose|über mit Wiederholung
the fraction|Bruch
end fraction|Ende Bruch
with nothing|mit nichts
the rule|Regel
end rule|Ende Regel
without premise|ohne Voraussetzung
gives|ergibt
the square root of|Wurzel aus
the cube root of|dritte Wurzel aus
end root|Ende Wurzel
boxed|eingerahmt
end boxed|Ende eingerahmt
crossed out|durchgestrichen
end crossed out|Ende durchgestrichen
becomes|wird zu
the part|Teil
end part|Ende Teil
labelled|beschriftet mit
above|darüber
below|darunter
with|mit
with dot above|mit Punkt darüber
with arrow above|mit Pfeil darüber
with left arrow above|mit Pfeil nach links darüber
with right arrow above|mit Pfeil nach rechts darüber
with left right arrow above|mit Pfeil nach links und rechts darüber
with diaeresis|mit Trema
with acute accent|mit Akut
with grave accent|mit Gravis
with circumflex|mit Zirkumflex
with cedilla|mit Cedille
evaluated at|ausgewertet bei
evaluated from|ausgewertet von
at|bei
of|von
from|von
for|für
end range|Ende Bereich
if|falls
otherwise|sonst
direct limit|direkter Limes
inverse limit|inverser Limes
limit|Limes
limit superior|Limes superior
limit inferior|Limes inferior
a table of|Tabelle mit
a matrix of|Matrix mit
with a line after column|mit einem Strich nach Spalte
with a line after row|mit einem Strich nach Zeile
and after row|und nach Zeile
and column|und Spalte
and row|und Zeile
with a line between all columns|mit einem Strich zwischen allen Spalten
with a line between all rows|mit einem Strich zwischen allen Zeilen
and between all rows|und zwischen allen Zeilen
between all columns|zwischen allen Spalten
between all rows|zwischen allen Zeilen
rows|Zeilen
row|Zeile
columns|Spalten
column|Spalte
end table|Ende Tabelle
end matrix|Ende Matrix
blank|leer
a value in|ein Wert je nach Fall,
cases|Fälle
case|Fall
end cases|Ende Fälle
per minute|pro Minute
end brace|Ende Klammer
a diagram of boxes|Diagramm aus Kästchen
a diagram of|Diagramm mit
end diagram|Ende Diagramm
one row|einer Zeile
after|nach
free|freien
bra|Bra
end bra|Ende Bra
ket|Ket
end ket|Ende Ket
norm|Norm
equation|Gleichung
equations|Gleichungen
comment:|Kommentar:
next|weiter
open paren|Klammer auf
close paren|Klammer zu
paren|Klammer
double paren|doppelte Klammer auf
close double paren|doppelte Klammer zu
open double paren|doppelte Klammer auf
open bracket|eckige Klammer auf
close bracket|eckige Klammer zu
open double bracket|doppelte eckige Klammer auf
close double bracket|doppelte eckige Klammer zu
open brace|geschweifte Klammer auf
close brace|geschweifte Klammer zu
open double brace|doppelte geschweifte Klammer auf
close double brace|doppelte geschweifte Klammer zu
open angle bracket|spitze Klammer auf
close angle bracket|spitze Klammer zu
open double angle bracket|doppelte spitze Klammer auf
close double angle bracket|doppelte spitze Klammer zu
open floor|untere Gaußklammer auf
close floor|untere Gaußklammer zu
open ceiling|obere Gaußklammer auf
close ceiling|obere Gaußklammer zu
open bag|Multimengenklammer auf
close bag|Multimengenklammer zu
open moustache|Schnurrbartklammer auf
close moustache|Schnurrbartklammer zu
open tortoise shell bracket|Schildkrötenklammer auf
close tortoise shell bracket|Schildkrötenklammer zu
upper left corner|obere linke Ecke
upper right corner|obere rechte Ecke
lower left corner|untere linke Ecke
lower right corner|untere rechte Ecke
open quote|Anführungszeichen auf
close quote|Anführungszeichen zu
vertical bar|senkrechter Strich
double vertical bar|doppelter senkrechter Strich
triple vertical bar|dreifacher senkrechter Strich
white bar|weißer Balken
right turnstile|Turnstile nach rechts
left tack|Reißnagel nach links
turnstile with two vertical bars|Turnstile mit zwei senkrechten Strichen
Lie derivative|Lie-Ableitung
pound sign|Pfundzeichen
double down tack|doppelter Reißnagel nach unten
left double tack|doppelter Reißnagel nach links
double vertical bar double right turnstile|doppelter senkrechter Strich mit doppeltem Turnstile
triple vertical bar right turnstile|dreifacher senkrechter Strich mit Turnstile
negated double vertical bar double right turnstile|verneinter doppelter senkrechter Strich mit doppeltem Turnstile
intercal|Intercal
dot dot dot|Punkt Punkt Punkt
dot dot|Punkt Punkt
vertical dots|senkrechte Punkte
diagonal dots|diagonale Punkte
rising diagonal dots|ansteigende diagonale Punkte
comma|Komma
semicolon|Semikolon
colon|Doppelpunkt
period|Punkt
point|Komma
dash|Gedankenstrich
section sign|Paragrafzeichen
paragraph sign|Absatzzeichen
visible space|sichtbares Leerzeichen
at sign|At-Zeichen
ampersand|Und-Zeichen
copyright|Copyright
close up|zusammenrücken
unknown symbol|unbekanntes Zeichen
apostrophe|Apostroph
pounds|Pfund
dollar|Dollar
dollars|Dollar
euro|Euro
yen|Yen
triangle|Dreieck
small|klein
small triangle|kleines Dreieck
left triangle|Dreieck nach links
right triangle|Dreieck nach rechts
down triangle|Dreieck nach unten
left triangle or equal|Dreieck nach links oder gleich
right triangle or equal|Dreieck nach rechts oder gleich
black triangle|schwarzes Dreieck
black right triangle|schwarzes Dreieck nach rechts
black left triangle|schwarzes Dreieck nach links
black down triangle|schwarzes Dreieck nach unten
square|Quadrat
black square|schwarzes Quadrat
black circle|schwarzer Kreis
diamond|Raute
black diamond|schwarze Raute
diamond with a dot|Raute mit Punkt
lozenge|Rhombus
black lozenge|schwarzer Rhombus
rectangle|Rechteck
ellipse|Ellipse
black ellipse|schwarze Ellipse
check mark|Häkchen
smile|Bogen unten
frown|Bogen oben
sharp|Kreuz-Vorzeichen
flat|Be-Vorzeichen
natural|Auflösungszeichen
Maltese cross|Malteserkreuz
dangerous bend|gefährliche Kurve
clubs|Kreuz-Karte
hearts|Herz
spades|Pik
black hearts|schwarzes Herz
white clubs|weißes Kreuz-Karte
white spades|weißes Pik
star of David|Davidstern
moon|Mond
sun|Sonne
Mercury|Merkur
Venus|Venus
Earth|Erde
Mars|Mars
Jupiter|Jupiter
Saturn|Saturn
Uranus|Uranus
Neptune|Neptun
Pluto|Pluto
alternating current|Wechselstrom
single bond|Einfachbindung
double bond|Doppelbindung
triple bond|Dreifachbindung
dotted bond|punktierte Bindung
end of proof|Ende des Beweises
tangential|tangential
sine|Sinus
cosine|Kosinus
tangent|Tangens
cotangent|Kotangens
natural log|natürlicher Logarithmus
determinant|Determinante
exponential|Exponentialfunktion
exponential of|Exponentialfunktion von
meters|Meter
seconds|Sekunden
grams|Gramm
kelvins|Kelvin
watts|Watt
amperes|Ampere
volts|Volt
liters|Liter
joules|Joule
newtons|Newton
teslas|Tesla
farads|Farad
henries|Henry
hertz|Hertz
coulombs|Coulomb
pascals|Pascal
radians|Radiant
arcseconds|Bogensekunden
arcminutes|Bogenminuten
moles|Mol
molar|molar
gauss|Gauß
janskys|Jansky
electronvolts|Elektronenvolt
ohms|Ohm
kilohms|Kiloohm
megohms|Megaohm
barns|Barn
hours|Stunden
minutes|Minuten
gigaohms|Gigaohm
teraohms|Teraohm
milliohms|Milliohm
nanoohms|Nanoohm
picoohms|Picoohm
microohms|Mikroohm
asymptotic sign|Asymptotik-Zeichen
equivalence sign|Äquivalenzzeichen
isomorphism sign|Isomorphiezeichen
coproduct sign|Koproduktzeichen
parallel sign|Parallelzeichen
star sign|Sternzeichen
bowtie|Schleife
box|Kästchen
hyphen|Bindestrich
multiset union|Multimengen-Vereinigung
two-headed right arrow|Pfeil nach rechts mit zwei Spitzen
is right arrow with hook|Pfeil nach rechts mit Haken
is less than or similar to|kleiner oder ähnlich
is greater than or similar to|größer oder ähnlich
is linearly equivalent to|linear äquivalent zu
is majorised by|wird majorisiert von
does not dominate|dominiert nicht
does not prove or equal|beweist nicht oder ist gleich
does not precede or equal|liegt nicht vor und ist nicht gleich
does not succeed or equal|liegt nicht nach und ist nicht gleich
does not scale as|skaliert nicht wie
does not majorize|majorisiert nicht
does not strictly dominate|dominiert nicht strikt
rewrites to|wird umgeschrieben zu
turned subset of or equal to|gedrehte Teilmenge oder gleich
slanted equals|schräges Gleich
is exact|exakt
exact|exakt
big wedge|großer Keil
big vee|großer umgekehrter Keil
inverse|invers
inverse transpose|invers transponiert
five-pointed star|fünfzackiger Stern
superscript triangle down|hochgestelltes Dreieck nach unten
hyperbolic sine|Sinus hyperbolicus
hyperbolic cosine|Kosinus hyperbolicus
hyperbolic tangent|Tangens hyperbolicus
the absolute value of|Betrag von
end absolute value|Ende Betrag
end norm|Ende Norm
end drawing|Ende Zeichnung
with repeating digit|mit Periode
with repeating digits|mit Periode
the word sub|das Wort sub
the word end|das Wort end
the word over|das Wort over
essential supremum|wesentliches Supremum
essential infimum|wesentliches Infimum
about|ungefähr
slanted|schräg
equals with|gleich, mit
probability|Wahrscheinlichkeit
trace|Spur
inner|inneres
an arrow|ein Pfeil
another arrow|ein anderer Pfeil
the arrow labelled|dem Pfeil mit der Beschriftung
the arrow from|dem Pfeil von
the first arrow from|dem ersten Pfeil von
the second arrow from|dem zweiten Pfeil von
the third arrow from|dem dritten Pfeil von
a point between|einem Punkt zwischen
arrow from|Pfeil von
dashed arrow from|gestrichelter Pfeil von
double arrow from|Doppelpfeil von
triple arrow from|Dreifachpfeil von
hooked arrow from|Hakenpfeil von
arrow with a double head|Pfeil mit doppelter Spitze
arrow with a double head from|Pfeil mit doppelter Spitze von
tailed arrow from|Pfeil mit Schaft von
two-way arrow from|Pfeil in beide Richtungen von
wavy arrow from|Wellenpfeil von
maps-to arrow from|Abbildungspfeil von
line from|Linie von
dashed line from|gestrichelte Linie von
double line from|doppelte Linie von
wavy line from|Wellenlinie von
equal sign from|Gleichheitszeichen von
corner sign|Eckzeichen
itself|sich selbst
each cell of row|jeder Zelle der Zeile
each cell of column|jeder Zelle der Spalte
to the next|zur nächsten
to the one before|zur vorigen
to the one below|zu der darunter
to the one above|zu der darüber
one-to-one|eins zu eins
empty|leer
Figure|Abbildung
Table|Tabelle
no description by the author yet|noch keine Beschreibung
its name in the source, no description by the author yet|Name in der Quelle, noch keine Beschreibung
see the description of|siehe die Beschreibung von
the figure before it|der Abbildung davor
part|Teil
drawing with arrows|Zeichnung mit Pfeilen
drawing with the labels|Zeichnung mit den Beschriftungen
drawing with the label|Zeichnung mit der Beschriftung
with arrows|mit Pfeilen
with the labels|mit den Beschriftungen
with the label|mit der Beschriftung
drawing with title:|Zeichnung mit Titel:
drawing with|Zeichnung mit
drawing without a description|Zeichnung ohne Beschreibung
picture with the labels|Bild mit den Beschriftungen
picture with the label|Bild mit der Beschriftung
picture with the words|Bild mit den Wörtern
picture with the word|Bild mit dem Wort
picture with|Bild mit
the labels|die Beschriftungen
the label|die Beschriftung
the words|die Wörter
the word|das Wort
different labels|verschiedenen Beschriftungen
many different labels|vielen verschiedenen Beschriftungen
title:|Titel:
legend:|Legende:
legend for all panels|Legende für alle Teilbilder
x axis:|x-Achse:
y axis:|y-Achse:
y axis on the right:|y-Achse rechts:
z axis:|z-Achse:
x axis|x-Achse
y axis|y-Achse
z axis|z-Achse
numbers|Zahlen
number|Zahl
dotted arrow|gepunkteter Pfeil
dotted arrow from|gepunkteter Pfeil von
dotted line from|gepunktete Linie von
thick arrow from|dicker Pfeil von
thick line from|dicke Linie von
thick dashed arrow from|dicker gestrichelter Pfeil von
thick dashed line from|dicke gestrichelte Linie von
thick dotted arrow from|dicker gepunkteter Pfeil von
thick dotted line from|dicke gepunktete Linie von
thick two-way arrow from|dicker Pfeil in beide Richtungen von
colour bar:|Farbskala:
colour bar|Farbskala
names|Namen
name|Name
drawing with tree:|Zeichnung mit Baum:
picture with tree:|Bild mit Baum:
drawing with a tree of|Zeichnung mit einem Baum von
tree:|Baum:
a tree of|ein Baum von
nodes in|Knoten in
levels|Ebenen
under|unter
edge|Kante
a node without words|ein Knoten ohne Worte
the label beginning|Beschriftung mit dem Anfang
the first|dem ersten
the second|dem zweiten
the third|dem dritten
the fourth|dem vierten
the fifth|dem fünften
the sixth|dem sechsten
the seventh|dem siebten
the eighth|dem achten
the ninth|dem neunten
the tenth|dem zehnten
is at most a constant times|höchstens eine Konstante mal
is at least a constant times|mindestens eine Konstante mal
is at most a constant depending on|höchstens eine Konstante abhängig von
is at least a constant depending on|mindestens eine Konstante abhängig von
a picture|ein Bild
the real part|Realteil
the imaginary part|Imaginärteil
plus sign|Pluszeichen
minus sign|Minuszeichen
drawing:|Zeichnung:
turnstile|Turnstile
presuperscript|links hochgestellt
presubscript|links Index
modulo|modulo
equivalence|Äquivalenz
equals sign|Gleichheitszeichen
cup|Vereinigungszeichen
cap|Durchschnittszeichen
subset sign|Teilmengenzeichen
superset sign|Obermengenzeichen
subset or equal sign|Zeichen für Teilmenge oder gleich
superset or equal sign|Zeichen für Obermenge oder gleich
boxed text|eingerahmter Text
much-less-than sign|Zeichen für viel kleiner
much-greater-than sign|Zeichen für viel größer
back to|zurück zu
red|rot
all red|alles rot
green|grün
all green|alles grün
blue|blau
all blue|alles blau
orange|orangefarben
all orange|alles orangefarben
brown|braun
all brown|alles braun
purple|violett
all purple|alles violett
pink|pinkfarben
all pink|alles pinkfarben
turquoise|türkis
all turquoise|alles türkis
violet|violett
all violet|alles violett
lavender|lavendelfarben
all lavender|alles lavendelfarben
lilac|lila
all lilac|alles lila
magenta|magentafarben
all magenta|alles magentafarben
teal|petrolfarben
all teal|alles petrolfarben
cyan|cyanfarben
all cyan|alles cyanfarben
grey|grau
all grey|alles grau
shaded|schattiert
all italic|alles kursiv
all shaded|alles schattiert
olive|olivgrün
all olive|alles olivgrün
yellow|gelb
all yellow|alles gelb
light red|hellrot
all light red|alles hellrot
light green|hellgrün
all light green|alles hellgrün
light blue|hellblau
all light blue|alles hellblau
light orange|hellorangefarben
all light orange|alles hellorangefarben
light brown|hellbraun
all light brown|alles hellbraun
light purple|hellviolett
all light purple|alles hellviolett
light pink|hellpinkfarben
all light pink|alles hellpinkfarben
light turquoise|helltürkis
all light turquoise|alles helltürkis
light yellow|hellgelb
all light yellow|alles hellgelb
dark red|dunkelrot
all dark red|alles dunkelrot
dark green|dunkelgrün
all dark green|alles dunkelgrün
dark blue|dunkelblau
all dark blue|alles dunkelblau
dark orange|dunkelorangefarben
all dark orange|alles dunkelorangefarben
dark brown|dunkelbraun
all dark brown|alles dunkelbraun
dark purple|dunkelviolett
all dark purple|alles dunkelviolett
dark pink|dunkelpinkfarben
all dark pink|alles dunkelpinkfarben
dark turquoise|dunkeltürkis
all dark turquoise|alles dunkeltürkis
dark yellow|dunkelgelb
all dark yellow|alles dunkelgelb
all bold|alles fett
all numbers bold|alle Zahlen fett
all numbers italic|alle Zahlen kursiv
struck out|durchgestrichen
end struck out|Ende durchgestrichen
the same author or authors|dieselbe Person oder dieselben Personen
reference|Quelle
references|Quellen
badge:|Abzeichen:
ORCID|ORCID
Creative Commons|Creative Commons
labels|Beschriftungen
labels:|Beschriftungen:
labels in|Beschriftungen in
labels on the left:|Beschriftungen links:
labels above:|Beschriftungen oben:
labels above all:|Beschriftungen über allem:
above all:|über allem:
below all:|unter allem:
between them:|zwischen ihnen:
on the left:|links:
in the middle:|in der Mitte:
on the right:|rechts:
at the top left:|oben links:
at the top right:|oben rechts:
at the bottom left:|unten links:
at the bottom right:|unten rechts:
above:|oben:
below:|unten:
numbers in|Zahlen in
other number|weitere Zahl
other numbers|weitere Zahlen
the number|Zahl
the other number|weitere Zahl
from left to right|von links nach rechts
from top to bottom|von oben nach unten
from bottom to top|von unten nach oben
value|Wert
values|Werte
line|Linie
lines|Linien
other line|weitere Linie
other lines|weitere Linien
other parts|weitere Teile
other lines are not told|weitere Linien sind nicht genannt
the lines and arrows are not told|die Linien und Pfeile sind nicht genannt
other lines and arrows are not told|weitere Linien und Pfeile sind nicht genannt
other signs are not told|weitere Zeichen sind nicht genannt
other parts are not told|weitere Teile sind nicht genannt
name not told|Name nicht genannt
the legend is not told|die Legende ist nicht genannt
there may be more words|es kann mehr Wörter geben
up to|bis
loops from a label to itself|Schleifen von einer Beschriftung zu sich selbst
loop from a label to itself|Schleife von einer Beschriftung zu sich selbst
the numbers are not told|die Zahlen sind nicht genannt
other numbers are not told|weitere Zahlen sind nicht genannt
other words are not told|weitere Wörter sind nicht genannt
the labels are not told|die Beschriftungen sind nicht genannt
not told:|nicht genannt:
other labels|weitere Beschriftungen
other labels:|weitere Beschriftungen:
another label:|eine weitere Beschriftung:
lines and arrows|Linien und Pfeile
other lines and arrows|weitere Linien und Pfeile
arrows and other lines|Pfeile und weitere Linien
other arrows and other lines|weitere Pfeile und Linien
other signs|weitere Zeichen
other values|weitere Werte
values and error bars|Werte und Fehlerbalken
other values and error bars|weitere Werte und Fehlerbalken
error bars|Fehlerbalken
pictures|Bilder
what is plotted|was gezeichnet ist
how they belong together|was wozu gehört
pictures are not told|Bilder sind nicht beschrieben
panel|Teilbild
panels, not told apart|Teilbildern, nicht einzeln beschrieben
coloured areas|farbige Flächen
coloured areas are not told|farbige Flächen sind nicht beschrieben
bars are not told|Balken sind nicht beschrieben
marked points|markierte Punkte
marked points are not told|markierte Punkte sind nicht beschrieben
a marked point|ein markierter Punkt
a marked point is not told|ein markierter Punkt ist nicht beschrieben
a circle|ein Kreis
a circle is not told|ein Kreis ist nicht beschrieben
how they belong together is not told|was wozu gehört, ist nicht genannt
in all|insgesamt
between the labels, not told one by one|zwischen den Beschriftungen, nicht einzeln beschrieben
the values are not told|die Werte sind nicht genannt
the bars stand one on another|die Balken stehen übereinander
other values are not told|weitere Werte sind nicht genannt
the values and error bars are not told|die Werte und Fehlerbalken sind nicht genannt
other values and error bars are not told|weitere Werte und Fehlerbalken sind nicht genannt
error bars are not told|Fehlerbalken sind nicht genannt
what is plotted is not told|was gezeichnet ist, ist nicht beschrieben
other labels are not told|weitere Beschriftungen sind nicht genannt
among them|darunter
the lines are not told|die Linien sind nicht genannt
arrow is not told|Pfeil ist nicht genannt
arrows are not told|Pfeile sind nicht genannt
other arrow is not told|weiterer Pfeil ist nicht genannt
other arrows are not told|weitere Pfeile sind nicht genannt
arrow and other lines are not told|Pfeil und weitere Linien sind nicht genannt
arrows and other lines are not told|Pfeile und weitere Linien sind nicht genannt
other arrow and other lines are not told|weiterer Pfeil und weitere Linien sind nicht genannt
other arrows and other lines are not told|weitere Pfeile und weitere Linien sind nicht genannt
arrows|Pfeile
other arrow|weiterer Pfeil
other arrows|weitere Pfeile
two-way arrow|Pfeil in beide Richtungen
two-way arrows|Pfeile in beide Richtungen
other two-way arrow|weiterer Pfeil in beide Richtungen
other two-way arrows|weitere Pfeile in beide Richtungen
plot|Kurve
plots|Kurven
other plot|weitere Kurve
other plots|weitere Kurven
bars|Balken
bars in|Balken in
series|Reihen
points|Punkte
coloured area|farbige Fläche
mesh|Gitterfläche
through|durch
between the labels|zwischen den Beschriftungen
joined to|verbunden mit
and labelled|und beschriftet mit
arrow to the right|Pfeil nach rechts
arrow to the left|Pfeil nach links
arrow upwards|Pfeil nach oben
arrow downwards|Pfeil nach unten
at its end|am Ende
accepting|akzeptierend
accepting:|akzeptierend:
node:|Knoten:
nodes:|Knoten:
vertical line|senkrechte Linie
inverted capital U|umgekehrtes großes U
inverted capital V|umgekehrtes großes V
inverted capital T|umgekehrtes großes T
horizontal line|waagerechte Linie
normal order of|Normalordnung von
end normal order|Ende Normalordnung
subject to|unter der Nebenbedingung
with respect to|bezüglich
is set to|wird gesetzt auf
acts on|wirkt auf
is acted on by|unter der Wirkung von
empty-set sign|Leere-Menge-Zeichen
double tilde|doppelte Tilde
is compactly contained in|ist kompakt enthalten in
`,
};
