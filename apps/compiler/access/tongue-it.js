/** What is told of formulas and pictures in Italian: tongue.js. The words are those of a lecture; MathCAT has no Italian yet. */
const FACES = { mirrored: 'speculare', capital: 'maiuscola', bold: 'grassetto', script: 'calligrafica', handwritten: 'manoscritta', fraktur: 'gotica', blackboard: 'a doppio tratto', variant: 'variante', 'sans-serif': 'senza grazie', typewriter: 'da macchina', upright: 'dritta', calligraphic: 'calligrafica', italic: 'inclinata', final: 'finale' };
const GREEK = { alpha: 'alfa', beta: 'beta', gamma: 'gamma', delta: 'delta', epsilon: 'epsilon', zeta: 'zeta', eta: 'eta', theta: 'teta', iota: 'iota', kappa: 'cappa', lambda: 'lambda', mu: 'mu', nu: 'nu', xi: 'csi', omicron: 'omicron', pi: 'pi', rho: 'ro', sigma: 'sigma', tau: 'tau', upsilon: 'upsilon', phi: 'fi', chi: 'chi', psi: 'psi', omega: 'omega' };
/** The marks of a legend; whether they are feminine. */
const SHAPES = { line: ['linea', true], square: ['quadrato'], rectangle: ['rettangolo'], circle: ['cerchio'], triangle: ['triangolo'], diamond: ['rombo'], 'check mark': ['segno di spunta'], cross: ['croce', true] };
const COLOURS = { red: ['rosso', 'rossa'], orange: ['arancione'], yellow: ['giallo', 'gialla'], green: ['verde'], turquoise: ['turchese'], blue: ['blu'], purple: ['viola'], pink: ['rosa'], brown: ['marrone'] };
const LOOKS = { dashed: ['tratteggiato', 'tratteggiata'], dotted: ['punteggiato', 'punteggiata'], 'dash-dotted': ['a tratti e punti'], open: ['vuoto', 'vuota'] };
const SHADES = { light: 'chiaro', dark: 'scuro' };
const agreed = ([one, other], isFeminine) => (isFeminine && other) || one;

module.exports = {
  /** "dark red dashed line with an open circle" by its parts: { shade, colour, looks, shape, mark }, the mark being such parts again. */
  key: ({ shade, colour, looks, shape, mark }) => {
    const [noun, isFeminine] = SHAPES[shape];
    const tint = colour && (shade ? `${COLOURS[colour][0]} ${SHADES[shade]}` : agreed(COLOURS[colour], isFeminine));
    const inner = mark && `con ${SHAPES[mark.shape][1] ? 'una' : 'un'} ${[SHAPES[mark.shape][0], ...mark.looks.map((l) => agreed(LOOKS[l], SHAPES[mark.shape][1]))].join(' ')}`;
    return [noun, tint, ...looks.map((l) => agreed(LOOKS[l], isFeminine)), inner].filter(Boolean).join(' ');
  },
  greek: (word) => (Object.hasOwn(GREEK, word) ? GREEK[word] : null),
  letter: (name, faces) => [name, ...(faces.includes('capital') ? [FACES.capital] : []), ...faces.filter((f) => f !== 'capital').map((f) => FACES[f])].join(' '),
  withArticle: (noun) => (/^(?:unione|intersezione|integrale)/.test(noun) ? `l'${noun}` : /^(?:somma|doppia|tripla)/.test(noun) ? `la ${noun}` : `il ${noun}`),
  /** The article behind a word: "dell'integrale", "al limite". */
  joined: (word, noun) => { const [, article, blank, rest] = /^(il|l[ao']|le|i|gli)( ?)(.*)$/s.exec(noun) || []; const start = { di: 'de', a: 'a', da: 'da', in: 'ne', su: 'su' }[word]; return article && start ? `${start}${{ il: 'l', i: 'i', gli: 'gli' }[article] ?? `l${article}`}${blank}${rest}` : null; },
  /** What the web page and the links of the PDF say by themselves. */
  page: { contents: 'Indice', skip: 'Vai al testo', notes: 'Note', note: 'Nota', noteOf: (label) => `nota ${label}`, mark: 'Richiamo', back: 'Torna al testo', cited: (i, n) => `Torna alla citazione ${i} di ${n}`, formula: 'Formula', code: 'Codice', table: 'Tabella', scrolls: (name) => `${name}, scorrevole`, description: 'Descrizione dell’immagine', untitled: 'Senza titolo', field: 'Campo', linkTo: 'Collegamento a', link: 'Collegamento', here: 'destinazione in questo documento' },
  /** An arrow of a diagram that looks two ways: dashed and hooked. */
  drawn: { arrow: 'freccia', line: 'linea', from: 'da', and: 'e', dashed: 'tratteggiata', dotted: 'a puntini', hooked: 'con uncino', 'two-headed': 'a due punte', tailed: 'con coda', double: 'doppia', 'two-way': 'nei due sensi', wavy: 'ondulata', 'maps-to': 'con barra' },
  isAboveOf: true,
  /** The dot that stands for a thing left open, beside a comma. */
  place: 'punto centrale',
  tends: 'tende a',
  saysTimes: true,
  limits: { and: 'e', over: 'su', from: 'da', to: 'a', as: 'per', goesTo: 'che tende a', above: 'sopra a' },
  /** Behind how often a label stands there: (3 times). */
  sign: 'segno',
  times: 'volte',
  alone: { equals: 'segno di uguale', 'composed with': 'composizione' },
  root: (degree) => `radice ${degree}-esima di`,
  negated: (said) => `non ${said}`,
  withoutIs: (said) => said.replace(/^(?:è|viene) /, ''),
  micro: (unit) => `micro${unit}`,
  ordinal: (word) => `${word}-esimo`,
  /** Units behind a number, one and many. */
  units: { meter: ['metro', 'metri'], second: ['secondo', 'secondi'], gram: ['grammo', 'grammi'], kelvin: ['kelvin', 'kelvin'], ampere: ['ampere', 'ampere'], volt: ['volt', 'volt'], watt: ['watt', 'watt'], joule: ['joule', 'joule'], newton: ['newton', 'newton'], tesla: ['tesla', 'tesla'], coulomb: ['coulomb', 'coulomb'], farad: ['farad', 'farad'], henry: ['henry', 'henry'], liter: ['litro', 'litri'], hertz: ['hertz', 'hertz'], pascal: ['pascal', 'pascal'], electronvolt: ['elettronvolt', 'elettronvolt'], mole: ['mole', 'moli'], parsec: ['parsec', 'parsec'], year: ['anno', 'anni'], radian: ['radiante', 'radianti'], steradian: ['steradiante', 'steradianti'], jansky: ['jansky', 'jansky'], erg: ['erg', 'erg'], hour: ['ora', 'ore'], minute: ['minuto', 'minuti'], arcsecond: ["secondo d'arco", "secondi d'arco"], arcminute: ["minuto d'arco", "minuti d'arco"], ohm: ['ohm', 'ohm'], barn: ['barn', 'barn'] },
  prefixed: (prefix, unit) => ({ kilo: 'chilo', hecto: 'etto' }[prefix] || prefix) + unit,
  /** "per" is said of a product. */
  per: (unit) => (/^[aeiouh](?!ertz)/i.test(unit) ? `all'${unit}` : /^s[^aeiou]/.test(unit) ? `allo ${unit}` : /mole$/.test(unit) ? `alla ${unit}` : `al ${unit}`),
  words: `
equals|uguale a
is equal to|uguale a
plus|più
minus|meno
plus or minus|più o meno
minus or plus|meno o più
times|per
cross|croce
dot|punto
star|stella
divided by|diviso per
over|fratto
slash|barra obliqua
backslash|barra rovesciata
double slash|doppia barra obliqua
double backslash|doppia barra rovesciata
is less than|minore di
is greater than|maggiore di
less than|minore di
greater than|maggiore di
is less than or equal to|minore o uguale a
is greater than or equal to|maggiore o uguale a
less than or equal to|minore o uguale a
greater than or equal to|maggiore o uguale a
is not equal to|diverso da
is not less than|non minore di
is not greater than|non maggiore di
is approximately|circa
is about|circa
approximately|circa
is approximately equal to|circa uguale a
is approximately or equal to|circa o esattamente uguale a
is identical to|identico a
is equivalent to|equivalente a
is equivalent or isomorphic to|equivalente o isomorfo a
is conjugate to|coniugato a
is similar to|simile a
is similar or equal to|simile o uguale a
is congruent to|congruente a
is isomorphic to|isomorfo a
is prime|è primo
annuity symbol|simbolo di annualità
candrabindu|Candrabindu
corner|spigolo
turned comma|virgola capovolta
bridge|ponte
hook|uncino
curved arrow|freccia curva
double vertical bar double left turnstile|doppia barra verticale doppio tornello a sinistra
integral with square|integrale con quadrato
open angle bracket with bar|parentesi angolare con barra aperta
close angle bracket with bar|parentesi angolare con barra chiusa
circle with horizontal bar|cerchio con barra orizzontale
integral with double stroke|integrale con doppio tratto
big double wedge|cuneo doppio grande
big double vee|cuneo doppio rovesciato grande
clockwise contour integral|integrale curvilineo in senso orario
anticlockwise contour integral|integrale curvilineo in senso antiorario
fat semicolon|punto e virgola spesso
barred left tack|puntina sinistra con barra
left multimap|multiapplicazione a sinistra
left double arrow|doppia freccia a sinistra
cent sign|simbolo del centesimo
dotless i|i senza punto
dotless j|j senza punto
stroke|tratto
turned Y|Y capovolta
precedes or is similar to|precede o è simile a
succeeds or is similar to|segue o è simile a
union with dot|unione con punto
and is prime|ed è primo
is left adjoint to|aggiunto sinistro di
derives and is|dimostra ed è
derived from|dimostrato da
is proportional to|proporzionale a
is asymptotically equal to|asintoticamente uguale a
is asymptotically equivalent to|asintoticamente equivalente a
is distributed as|distribuito come
is indifferent to|indifferente a
is distributed as, or similar to,|distribuito come, o simile a,
scales as|scala come
is up to constants at most|è, a meno di costanti, al più
is up to constants at least|è, a meno di costanti, almeno
is up to constants equal to|è, a meno di costanti, uguale a
is much less than|molto minore di
is much greater than|molto maggiore di
much less than|molto minore di
much greater than|molto maggiore di
is very much less than|moltissimo minore di
is very much greater than|moltissimo maggiore di
is absolutely continuous with respect to|assolutamente continuo rispetto a
is way below|ben al di sotto di
is less than or about|minore o circa uguale a
is greater than or about|maggiore o circa uguale a
is less than or greater than|minore o maggiore di
is greater than or less than|maggiore o minore di
is less than equal to or greater than|minore, uguale o maggiore di
is greater than equal to or less than|maggiore, uguale o minore di
less than above double line equal above greater than|minore sopra uguale sopra maggiore
greater than above double line equal above less than|maggiore sopra uguale sopra minore
is less than with dot|minore di, con punto
is greater than with dot|maggiore di, con punto
is less than, not equal to|minore e non uguale a
is greater than, not equal to|maggiore e non uguale a
is less than but not equal to|minore ma non uguale a
is greater than but not equal to|maggiore ma non uguale a
is less than but not equivalent to|minore ma non equivalente a
is greater than but not equivalent to|maggiore ma non equivalente a
is less than and not approximate|minore e non circa uguale a
is greater than and not approximate|maggiore e non circa uguale a
slanted equal to or less than|uguale inclinato o minore di
slanted equal to or greater than|uguale inclinato o maggiore di
is less than or equal to, with a dot,|minore o uguale a, con un punto,
is greater than or equal to, with a dot,|maggiore o uguale a, con un punto,
curly greater than|maggiore curvo
curly less than|minore curvo
curly greater than or equal to|maggiore curvo o uguale
curly less than or equal to|minore curvo o uguale
is preferred to|è preferito a
is less preferred than|è meno preferito di
is at least as preferred as|è almeno tanto preferito quanto
is at most as preferred as|è al più tanto preferito quanto
is better than|migliore di
is worse than|peggiore di
is at least as good as|è almeno buono quanto
is at most as good as|è al più buono quanto
dominates|domina
is dominated by|è dominato da
strictly dominates|domina strettamente
is strictly dominated by|è dominato strettamente da
majorizes|maggiorizza
is majorized by|è maggiorizzato da
is finer than|più fine di
is coarser than|meno fine di
is finer than or equal to|più fine o uguale a
is coarser than or equal to|meno fine o uguale a
precedes, with a dot,|precede, con un punto,
succeeds, with a dot,|segue, con un punto,
is covered by|è coperto da
covers|copre
is strictly majorized by|è strettamente maggiorizzato da
strictly majorizes|maggiorizza strettamente
precedes|precede
succeeds|segue
precedes or equals|precede o è uguale a
succeeds or equals|segue o è uguale a
does not precede|non precede
does not succeed|non segue
precedes or is about|precede o è circa
succeeds or is about|segue o è circa
precedes but is not equal to|precede ma non è uguale a
succeeds but is not equal to|segue ma non è uguale a
precedes, not equal to,|precede, non uguale a,
succeeds, not equal to,|segue, non uguale a,
precedes but is not equivalent to|precede ma non è equivalente a
succeeds but is not equivalent to|segue ma non è equivalente a
precedes above not almost equal to|precede sopra non circa uguale a
succeeds above not almost equal to|segue sopra non circa uguale a
equals or precedes|uguale a o precede
equals or succeeds|uguale a o segue
is an elementary submodel of|è un sottomodello elementare di
is of the same order as|dello stesso ordine di
is defined as|definito come
defines|definisce
corresponds to|corrisponde a
is geometrically equal to|geometricamente uguale a
is approximately equal to or the image of|circa uguale a o l'immagine di
is the image of or approximately equal to|è l'immagine di o circa uguale a
equals, with a dot above,|uguale a, con un punto sopra,
equals, with a dot below,|uguale a, con un punto sotto,
equals, with a ring above,|uguale a, con un anello sopra,
equals, with a ring in it,|uguale a, con un anello dentro,
equals, with a v above,|uguale a, con una v sopra,
equals, with an arc above,|uguale a, con un arco sopra,
equals, with a star above,|uguale a, con una stella sopra,
equals, with a tilde above,|uguale a, con una tilde sopra,
equals, with a bump,|uguale a, con una gobba,
equals, with two bumps,|uguale a, con due gobbe,
equals sign with tilde|segno di uguale con tilde
similar-or-equal sign|segno simile o uguale
is congruent, not equal to,|congruente, non uguale a,
reversed tilde|tilde rovesciata
reversed tilde equals|tilde rovesciata uguale
reversed similar to|simile rovesciato a
reversed similar or equal to|simile rovesciato o uguale a
minus over tilde|meno sopra tilde
triple tilde|tripla tilde
is transverse to|trasversale a
is not perpendicular to|non perpendicolare a
is perpendicular to|perpendicolare a
perpendicular to|perpendicolare a
perpendicular|perpendicolare
perpendicular sign|segno perpendicolare
perp|ortogonale
is singular to|singolare rispetto a
is parallel to|parallelo a
is not parallel to|non parallelo a
parallel to|parallelo a
parallel|parallelo
equal and parallel to|uguale e parallelo a
exactly divides|divide esattamente
divides|divide
does not divide|non divide
is independent of|indipendente da
is not independent of|non indipendente da
converges weakly to|converge debolmente a
converges in distribution to|converge in distribuzione a
is a subgroup of|è un sottogruppo di
is a normal subgroup of|è un sottogruppo normale di
is a partition of|è una partizione di
satisfies|soddisfa
supports|sostiene
does not satisfy|non soddisfa
does not support|non sostiene
forces|forza
does not force|non forza
proves|dimostra
does not prove|non dimostra
models|soddisfa
does not model|non soddisfa
asserts|afferma
between|tra
in|in
not in|non in
contains|contiene
does not contain|non contiene
is a subset of|sottoinsieme di
is a subset of or equal to|sottoinsieme di o uguale a
is a superset of|sovrainsieme di
is a superset of or equal to|sovrainsieme di o uguale a
is a proper subset of|sottoinsieme proprio di
is a proper superset of|sovrainsieme proprio di
is not a subset of|non sottoinsieme di
is not a subset of or equal to|non né sottoinsieme di né uguale a
is not a superset of|non sovrainsieme di
is not a superset of or equal to|non né sovrainsieme di né uguale a
double subset|doppio sottoinsieme
double superset|doppio sovrainsieme
square subset|sottoinsieme quadrato
square superset|sovrainsieme quadrato
square subset or equal|sottoinsieme quadrato o uguale
square superset or equal|sovrainsieme quadrato o uguale
square subset, not equal|sottoinsieme quadrato, non uguale
square superset, not equal|sovrainsieme quadrato, non uguale
union|unione
intersection|intersezione
the union of|l'unione di
the intersection of|l'intersezione di
double intersection|doppia intersezione
double union|doppia unione
intersection with dot|intersezione con punto
disjoint union|unione disgiunta
square union|unione quadrata
square intersection|intersezione quadrata
double square union|doppia unione quadrata
double square intersection|doppia intersezione quadrata
set minus|meno l'insieme
the empty set|l'insieme vuoto
and|e logico
or|o logico
not|non
double wedge|cuneo doppio
double vee|cuneo doppio rovesciato
double barred wedge|cuneo con doppia barra
wedge with a dot|cuneo con punto
vee with a dot|cuneo rovesciato con punto
curly wedge|cuneo curvo
curly vee|cuneo curvo rovesciato
nand|non e
wedge|cuneo
vee|cuneo rovesciato
exclusive or|o esclusivo
reversed not|non rovesciato
for all|per ogni
there exists|esiste
there exists a unique|esiste un unico
there is no|non esiste
therefore|quindi
because|perché
where|dove
such that|tale che
given|dato
bottom|bottom
top|top
implies|implica
does not imply|non implica
is implied by|implicato da
if and only if|se e solo se
not if and only if|non equivale a
strictly implies|implica strettamente
is strictly implied by|implicato strettamente da
linear implication|implicazione lineare
complement|complemento
to|verso
does not converge weakly to|non converge debolmente a
does not go to|non va a
the number of|il numero di
is of the order of|è dell'ordine di
goes to, as|va a, quando
goes to|va a
from above|da sopra
from below|da sotto
leads to|porta a
maps to|viene mandato in
maps from|è immagine di
maps onto|viene mandato suriettivamente in
embeds into|si immerge in
does not embed into|non si immerge in
restricted to|ristretto a
in equilibrium with|in equilibrio con
yields|dà
does not yield|non dà
arrow|freccia
right arrow|freccia a destra
left arrow|freccia a sinistra
up arrow|freccia in su
down arrow|freccia in giù
left right arrow|freccia a sinistra e a destra
up down arrow|freccia in su e in giù
up right arrow|freccia in alto a destra
up left arrow|freccia in alto a sinistra
down right arrow|freccia in basso a destra
down left arrow|freccia in basso a sinistra
double arrow|freccia doppia a destra
right double arrow|freccia doppia a destra
double left arrow|freccia doppia a sinistra
double up arrow|freccia doppia in su
double down arrow|freccia doppia in giù
double up down arrow|freccia doppia in su e in giù
double up right arrow|freccia doppia in alto a destra
double down right arrow|freccia doppia in basso a destra
double up left arrow|freccia doppia in alto a sinistra
double down left arrow|freccia doppia in basso a sinistra
triple right arrow|freccia tripla a destra
triple left arrow|freccia tripla a sinistra
triple up arrow|freccia tripla in su
triple down arrow|freccia tripla in giù
right arrow with stroke|freccia barrata a destra
left arrow with stroke|freccia barrata a sinistra
left right arrow with stroke|freccia barrata a sinistra e a destra
dashed arrow|freccia tratteggiata
dashed right arrow|freccia tratteggiata a destra
dashed left arrow|freccia tratteggiata a sinistra
dashed up arrow|freccia tratteggiata in su
dashed down arrow|freccia tratteggiata in giù
hooked arrow|freccia con uncino
two-headed arrow|freccia a due punte
two-headed left arrow|freccia a due punte a sinistra
two-headed up arrow|freccia a due punte in su
two-headed down arrow|freccia a due punte in giù
maps-to arrow|freccia di applicazione
equilibrium arrow|freccia di equilibrio
right arrow with tail|freccia con coda a destra
left arrow with tail|freccia con coda a sinistra
left arrow with hook|freccia con uncino a sinistra
right arrow with hook|freccia con uncino a destra
left arrow with loop|freccia con cappio a sinistra
right arrow with loop|freccia con cappio a destra
up right arrow with hook|freccia con uncino in alto a destra
up left arrow with hook|freccia con uncino in alto a sinistra
down right arrow with hook|freccia con uncino in basso a destra
down left arrow with hook|freccia con uncino in basso a sinistra
left right wave arrow|freccia ondulata a sinistra e a destra
wavy left arrow|freccia ondulata a sinistra
wavy right arrow|freccia ondulata a destra
long wavy right arrow|freccia ondulata lunga a destra
arrow turning left|freccia che gira a sinistra
arrow turning right|freccia che gira a destra
down arrow turning left|freccia in giù che gira a sinistra
down arrow turning right|freccia in giù che gira a destra
up arrow with tip left|freccia in su con punta a sinistra
up arrow with tip right|freccia in su con punta a destra
up arrow from a bar|freccia in su da una barra
down arrow from a bar|freccia in giù da una barra
open right arrow|freccia aperta a destra
open left arrow|freccia aperta a sinistra
open left right arrow|freccia aperta a sinistra e a destra
arrow up right and down left|freccia in alto a destra e in basso a sinistra
arrow up left and down right|freccia in alto a sinistra e in basso a destra
clockwise circle arrow|freccia circolare in senso orario
anticlockwise circle arrow|freccia circolare in senso antiorario
two right arrows|due frecce a destra
two left arrows|due frecce a sinistra
two up arrows|due frecce in su
two down arrows|due frecce in giù
left and right arrows|frecce a sinistra e a destra
right and left arrows|frecce a destra e a sinistra
up and down arrows|frecce in su e in giù
down and up arrows|frecce in giù e in su
right harpoon|arpione a destra
left harpoon|arpione a sinistra
right harpoon down|arpione inferiore a destra
left harpoon down|arpione inferiore a sinistra
up harpoon|arpione in su
down harpoon|arpione in giù
down harpoon left|arpione sinistro in giù
right and left harpoons|arpioni a destra e a sinistra
left and right harpoons|arpioni a sinistra e a destra
up and down harpoon|arpione in su e in giù
up and down harpoons|arpioni in su e in giù
down and up harpoons|arpioni in giù e in su
left up right down harpoon|arpione sinistra su, destra giù
left down right up harpoon|arpione sinistra giù, destra su
two left harpoons|due arpioni a sinistra
two right harpoons|due arpioni a destra
two up harpoons|due arpioni in su
two down harpoons|due arpioni in giù
lightning bolt|fulmine
infinity|infinito
partial|parziale
nabla|nabla
nabla squared|nabla al quadrato
sum|somma
product|prodotto
coproduct|coprodotto
integral|integrale
contour integral|integrale curvilineo
double integral|integrale doppio
triple integral|integrale triplo
quadruple integral|integrale quadruplo
multiple integral|integrale multiplo
surface integral|integrale di superficie
volume integral|integrale di volume
mean integral|integrale medio
slashed integral|integrale barrato
circulation integral|integrale di circolazione
clockwise integral|integrale in senso orario
anticlockwise integral|integrale in senso antiorario
upper integral|integrale superiore
lower integral|integrale inferiore
sum integral|somma integrale
sum modulo two|somma modulo due
integral with intersection|integrale con intersezione
integral with union|integrale con unione
integral with a times sign|integrale con segno per
tensor product|prodotto tensoriale
direct sum|somma diretta
tensor|tensore
composed with|composto con
concatenated with|concatenato con
circle|cerchio
equals in distribution|uguale in distribuzione a
pushforward|misura immagine
caret|accento circonflesso
circle sign|segno di cerchio
elementwise times|per, elemento per elemento,
circled dot|punto cerchiato
circled plus|più cerchiato
circled minus|meno cerchiato
circled times|per cerchiato
circled slash|barra obliqua cerchiata
circled backslash|barra rovesciata cerchiata
circled star|stella cerchiata
circled ring|anello cerchiato
circled dash|trattino cerchiato
circled bar|barra cerchiata
circled equals|uguale cerchiato
circled division|divisione cerchiata
circled less than|minore cerchiato
circled greater than|maggiore cerchiato
circled|cerchiato
boxed plus|più riquadrato
boxed minus|meno riquadrato
boxed times|per riquadrato
boxed dot|punto riquadrato
boxed star|stella riquadrata
boxed slash|barra obliqua riquadrata
boxed backslash|barra rovesciata riquadrata
boxed circle|cerchio riquadrato
boxed square|quadrato riquadrato
box divided in two|riquadro diviso in due
left semidirect product|prodotto semidiretto sinistro
right semidirect product|prodotto semidiretto destro
wreath product|prodotto intrecciato
shuffle product|prodotto di mescolamento
interior product|prodotto interno
right interior product|prodotto interno destro
Hermitian conjugate|coniugato hermitiano
original of|originale di
image of|immagine di
multimap|multiapplicazione
double multimap|doppia multiapplicazione
monus|monus
dot plus|più con punto
minus with a dot below|meno con punto sotto
times with a dot|per con punto
division times|per di divisione
join|giunzione
meet|estremo inferiore
relative to|rispetto a
convolved with|convoluto con
interleaved with|alternato con
interleaving|alternanza
par|par
proportion|proporzione
dash colon|trattino due punti
restricted|ristretto
dual|duale
transpose|trasposta
dagger|dagger
double dagger|doppio dagger
prime|primo
double prime|secondo
triple prime|terzo
back prime|primo rovesciato
reversed prime|primo rovesciato
upper shriek|esclamativo superiore
lower shriek|esclamativo inferiore
hash|cancelletto
asterisk|asterisco
bullet|punto elenco
root|radice
bar|barra
hat|cappello
check|caron
breve|breve
vector|vettore
tilde|tilde
tilde sign|segno di tilde
acute|accento acuto
grave|accento grave
double dot|due punti sopra
triple dot|tre punti sopra
four dots|quattro punti sopra
ring|anello
arc|arco
indent|rientro
italic|corsivo
underlined|sottolineato
underscore|trattino basso
with stroke|barrato
factorial|fattoriale
double factorial|doppio fattoriale
exclamation mark|punto esclamativo
question mark|punto interrogativo
percent|per cento
per mille|per mille
degrees|gradi
degrees Celsius|gradi Celsius
degrees Fahrenheit|gradi Fahrenheit
angle|angolo
measured angle|angolo misurato
spherical angle|angolo sferico
right angle|angolo retto
diameter|diametro
diameter or average|diametro o media
ell|l
h bar|h barrata
Weierstrass p|p di Weierstrass
turned G|G ruotata
turned F|F ruotata
eth|eth
digamma|digamma
aleph|alef
beth|bet
gimel|ghimel
daleth|dalet
lambda bar|lambda barrata
mho|mho
the sum|la somma
the integers|gli interi
imaginary unit|unità immaginaria
imaginary i|i immaginaria
the real part of|la parte reale di
the imaginary part of|la parte immaginaria di
the signum of|il segno di
the Legendre symbol of|il simbolo di Legendre di
the Jacobi symbol of|il simbolo di Jacobi di
the Kronecker symbol of|il simbolo di Kronecker di
end symbol|fine simbolo
the transpose of|la trasposta di
to the power|elevato a
end power|fine potenza
end power,|fine potenza,
to the|alla
squared|al quadrato
cubed|al cubo
superscript|apice
end superscript|fine apice
left superscript|apice sinistro
left sub|pedice sinistro
sub|pedice
mark|richiamo
envelope|busta
open star|stella aperta
end sub|fine pedice
quantity|quantità
end quantity|fine quantità
choose|binomiale
multichoose|binomiale con ripetizione
the fraction|frazione
end fraction|fine frazione
with nothing|senza nulla
the rule|la regola
end rule|fine regola
without premise|senza premessa
gives|dà
the square root of|radice quadrata di
the cube root of|radice cubica di
end root|fine radice
boxed|riquadrato
end boxed|fine riquadro
crossed out|cancellato
end crossed out|fine cancellato
becomes|diventa
the part|la parte
end part|fine parte
labelled|con l'etichetta
above|sopra
below|sotto
with|con
with dot above|con punto sopra
with arrow above|con freccia sopra
with left arrow above|con una freccia verso sinistra sopra
with right arrow above|con una freccia verso destra sopra
with left right arrow above|con freccia a sinistra e a destra sopra
with diaeresis|con dieresi
with acute accent|con accento acuto
with grave accent|con accento grave
with circumflex|con accento circonflesso
with cedilla|con cediglia
evaluated at|valutato in
evaluated from|valutato da
at|a
of|di
from|da
for|per
end range|fine intervallo
if|se
otherwise|altrimenti
direct limit|limite diretto
inverse limit|limite inverso
limit|limite
limit superior|limite superiore
limit inferior|limite inferiore
a table of|tabella di
a matrix of|matrice di
with a line after column|con una linea dopo la colonna
with a line after row|con una linea dopo la riga
and after row|e dopo la riga
and column|e la colonna
and row|e la riga
with a line between all columns|con una linea tra tutte le colonne
with a line between all rows|con una linea tra tutte le righe
and between all rows|e tra tutte le righe
between all columns|tra tutte le colonne
between all rows|tra tutte le righe
rows|righe
row|riga
columns|colonne
column|colonna
end table|fine tabella
end matrix|fine matrice
blank|vuoto
a value in|un valore in
cases|casi
case|caso
end cases|fine casi
per minute|al minuto
end brace|fine graffa
a diagram of boxes|diagramma di caselle
a diagram of|diagramma di
end diagram|fine diagramma
one row|una riga
after|dopo
free|libere
bra|bra
end bra|fine bra
ket|ket
end ket|fine ket
norm|norma
equation|equazione
equations|equazioni
comment:|commento:
next|successivo
open paren|parentesi aperta
close paren|parentesi chiusa
paren|parentesi
double paren|doppia parentesi aperta
close double paren|doppia parentesi chiusa
open double paren|doppia parentesi aperta
open bracket|quadra aperta
close bracket|quadra chiusa
open double bracket|doppia quadra aperta
close double bracket|doppia quadra chiusa
open brace|graffa aperta
close brace|graffa chiusa
open double brace|doppia graffa aperta
close double brace|doppia graffa chiusa
open angle bracket|parentesi angolare aperta
close angle bracket|parentesi angolare chiusa
open double angle bracket|doppia parentesi angolare aperta
close double angle bracket|doppia parentesi angolare chiusa
open floor|parte intera inferiore aperta
close floor|parte intera inferiore chiusa
open ceiling|parte intera superiore aperta
close ceiling|parte intera superiore chiusa
open bag|sacca aperta
close bag|sacca chiusa
open moustache|baffo aperto
close moustache|baffo chiuso
open tortoise shell bracket|parentesi a guscio aperta
close tortoise shell bracket|parentesi a guscio chiusa
upper left corner|angolo superiore sinistro
upper right corner|angolo superiore destro
lower left corner|angolo inferiore sinistro
lower right corner|angolo inferiore destro
open quote|virgolette aperte
close quote|virgolette chiuse
vertical bar|barra verticale
double vertical bar|doppia barra verticale
triple vertical bar|tripla barra verticale
white bar|barra bianca
right turnstile|tornello destro
left tack|puntina sinistra
turnstile with two vertical bars|tornello con due barre verticali
Lie derivative|derivata di Lie
pound sign|segno di sterlina
double down tack|doppia puntina in giù
left double tack|doppia puntina sinistra
double vertical bar double right turnstile|doppia barra verticale con doppio tornello destro
triple vertical bar right turnstile|tripla barra verticale con tornello destro
negated double vertical bar double right turnstile|doppia barra verticale con doppio tornello destro negato
intercal|intercal
dot dot dot|puntini di sospensione
dot dot|punto punto
vertical dots|puntini verticali
diagonal dots|puntini in diagonale
rising diagonal dots|puntini in diagonale ascendente
comma|virgola
semicolon|punto e virgola
colon|due punti
period|punto
point|virgola
dash|trattino
section sign|segno di paragrafo
paragraph sign|segno di capoverso
visible space|spazio visibile
at sign|chiocciola
ampersand|e commerciale
copyright|copyright
close up|unire
unknown symbol|simbolo sconosciuto
apostrophe|apostrofo
pounds|sterline
dollar|dollaro
dollars|dollari
euro|euro
yen|yen
triangle|triangolo
small|piccola
small triangle|triangolo piccolo
left triangle|triangolo a sinistra
right triangle|triangolo a destra
down triangle|triangolo in giù
left triangle or equal|triangolo a sinistra o uguale
right triangle or equal|triangolo a destra o uguale
black triangle|triangolo nero
black right triangle|triangolo nero a destra
black left triangle|triangolo nero a sinistra
black down triangle|triangolo nero in giù
square|quadrato
black square|quadrato nero
black circle|cerchio nero
diamond|rombo
black diamond|rombo nero
diamond with a dot|rombo con punto
lozenge|losanga
black lozenge|losanga nera
rectangle|rettangolo
ellipse|ellisse
black ellipse|ellisse nera
check mark|segno di spunta
smile|sorriso
frown|broncio
sharp|diesis
flat|bemolle
natural|bequadro
Maltese cross|croce di Malta
dangerous bend|curva pericolosa
clubs|fiori
hearts|cuori
spades|picche
black hearts|cuori neri
white clubs|fiori bianchi
white spades|picche bianche
star of David|stella di David
moon|luna
sun|Sole
Mercury|Mercurio
Venus|Venere
Earth|Terra
Mars|Marte
Jupiter|Giove
Saturn|Saturno
Uranus|Urano
Neptune|Nettuno
Pluto|Plutone
alternating current|corrente alternata
single bond|legame singolo
double bond|legame doppio
triple bond|legame triplo
dotted bond|legame a puntini
end of proof|fine della dimostrazione
tangential|tangenziale
sine|seno
cosine|coseno
tangent|tangente
cotangent|cotangente
natural log|logaritmo naturale
determinant|determinante
exponential|esponenziale
exponential of|esponenziale di
meters|metri
seconds|secondi
grams|grammi
kelvins|kelvin
watts|watt
amperes|ampere
volts|volt
liters|litri
joules|joule
newtons|newton
teslas|tesla
farads|farad
henries|henry
hertz|hertz
coulombs|coulomb
pascals|pascal
radians|radianti
arcseconds|secondi d'arco
arcminutes|minuti d'arco
moles|moli
molar|molare
gauss|gauss
janskys|jansky
electronvolts|elettronvolt
ohms|ohm
kilohms|kiloohm
megohms|megaohm
barns|barn
hours|ore
minutes|minuti
gigaohms|gigaohm
teraohms|teraohm
milliohms|milliohm
nanoohms|nanoohm
picoohms|picoohm
microohms|microohm
asymptotic sign|segno asintotico
equivalence sign|segno di equivalenza
isomorphism sign|segno di isomorfismo
coproduct sign|segno di coprodotto
parallel sign|segno parallelo
star sign|segno di stella
bowtie|papillon
box|casella
hyphen|trattino
multiset union|unione di multinsiemi
two-headed right arrow|freccia a due punte a destra
is right arrow with hook|freccia con uncino a destra
is less than or similar to|minore o simile a
is greater than or similar to|maggiore o simile a
is linearly equivalent to|linearmente equivalente a
is majorised by|è maggiorizzato da
does not dominate|non domina
does not prove or equal|non dimostra né è uguale a
does not precede or equal|non precede né è uguale a
does not succeed or equal|non segue né è uguale a
does not scale as|non scala come
does not majorize|non maggiorizza
does not strictly dominate|non domina strettamente
rewrites to|si riscrive come
turned subset of or equal to|sottoinsieme ruotato o uguale
slanted equals|uguale inclinato
is exact|esatto
exact|esatto
big wedge|cuneo grande
big vee|cuneo rovesciato grande
inverse|inversa
inverse transpose|trasposta inversa
five-pointed star|stella a cinque punte
superscript triangle down|triangolo in giù in apice
hyperbolic sine|seno iperbolico
hyperbolic cosine|coseno iperbolico
hyperbolic tangent|tangente iperbolica
the absolute value of|valore assoluto di
end absolute value|fine valore assoluto
end norm|fine norma
end drawing|fine disegno
with repeating digit|con cifra periodica
with repeating digits|con cifre periodiche
the word sub|la parola sub
the word end|la parola end
the word over|la parola over
essential supremum|estremo superiore essenziale
essential infimum|estremo inferiore essenziale
about|circa
slanted|inclinato
equals with|uguale, con
probability|probabilità
trace|traccia
inner|interno
an arrow|una freccia
another arrow|un'altra freccia
the arrow labelled|la freccia con l'etichetta
the arrow from|la freccia da
the first arrow from|la prima freccia da
the second arrow from|la seconda freccia da
the third arrow from|la terza freccia da
a point between|un punto tra
arrow from|freccia da
dashed arrow from|freccia tratteggiata da
double arrow from|freccia doppia da
triple arrow from|freccia tripla da
hooked arrow from|freccia con uncino da
arrow with a double head|freccia con punta doppia
arrow with a double head from|freccia con punta doppia da
tailed arrow from|freccia con coda da
two-way arrow from|freccia nei due sensi da
wavy arrow from|freccia ondulata da
maps-to arrow from|freccia di applicazione da
line from|linea da
dashed line from|linea tratteggiata da
double line from|linea doppia da
wavy line from|linea ondulata da
equal sign from|segno di uguale da
corner sign|segno d'angolo
itself|se stessa
each cell of row|ogni cella della riga
each cell of column|ogni cella della colonna
to the next|alla successiva
to the one before|alla precedente
to the one below|a quella sotto
to the one above|a quella sopra
one-to-one|uno a uno
empty|vuoto
Figure|Figura
Table|Tabella
no description by the author yet|ancora senza descrizione
its name in the source, no description by the author yet|il suo nome nel sorgente, ancora senza descrizione
see the description of|vedi la descrizione di
the figure before it|la figura precedente
part|parte
drawing with arrows|disegno con frecce
drawing with the labels|disegno con le etichette
drawing with the label|disegno con l'etichetta
with arrows|con frecce
with the labels|con le etichette
with the label|con l'etichetta
drawing with title:|disegno con titolo:
drawing with|disegno con
drawing without a description|disegno senza descrizione
picture with the labels|immagine con le etichette
picture with the label|immagine con l'etichetta
picture with the words|immagine con le parole
picture with the word|immagine con la parola
picture with|immagine con
the labels|le etichette
the label|l'etichetta
the words|le parole
the word|la parola
different labels|etichette diverse
many different labels|molte etichette diverse
title:|titolo:
legend:|legenda:
legend for all panels|legenda di tutti i pannelli
x axis:|asse x:
y axis:|asse y:
y axis on the right:|asse y a destra:
z axis:|asse z:
x axis|asse x
y axis|asse y
z axis|asse z
numbers|numeri
number|numero
dotted arrow|freccia a puntini
dotted arrow from|freccia a puntini da
dotted line from|linea a puntini da
thick arrow from|freccia spessa da
thick line from|linea spessa da
thick dashed arrow from|freccia spessa tratteggiata da
thick dashed line from|linea spessa tratteggiata da
thick dotted arrow from|freccia spessa a puntini da
thick dotted line from|linea spessa a puntini da
thick two-way arrow from|freccia spessa nei due sensi da
colour bar:|scala dei colori:
colour bar|scala dei colori
names|nomi
name|nome
drawing with tree:|disegno con albero:
picture with tree:|immagine con albero:
drawing with a tree of|disegno con un albero di
tree:|albero:
a tree of|un albero di
nodes in|nodi su
levels|livelli
under|sotto
edge|arco
a node without words|un nodo senza parole
the label beginning|quella che inizia con
the first|il primo
the second|il secondo
the third|il terzo
the fourth|il quarto
the fifth|il quinto
the sixth|il sesto
the seventh|il settimo
the eighth|l'ottavo
the ninth|il nono
the tenth|il decimo
is at most a constant times|al più una costante per
is at least a constant times|almeno una costante per
is at most a constant depending on|al più una costante dipendente da
is at least a constant depending on|almeno una costante dipendente da
a picture|un'immagine
the real part|parte reale
the imaginary part|parte immaginaria
plus sign|segno più
minus sign|segno meno
drawing:|disegno:
turnstile|tornello
presuperscript|apice sinistro
presubscript|pedice sinistro
modulo|modulo
equivalence|equivalenza
equals sign|segno di uguale
cup|segno di unione
cap|segno di intersezione
subset sign|segno di sottoinsieme
superset sign|segno di sovrainsieme
subset or equal sign|segno di sottoinsieme o uguale
superset or equal sign|segno di sovrainsieme o uguale
boxed text|testo incorniciato
much-less-than sign|segno molto minore
much-greater-than sign|segno molto maggiore
back to|torna a
red|rosso
all red|tutto in rosso
green|verde
all green|tutto in verde
blue|blu
all blue|tutto in blu
orange|arancione
all orange|tutto in arancione
brown|marrone
all brown|tutto in marrone
purple|viola
all purple|tutto in viola
pink|rosa
all pink|tutto in rosa
turquoise|turchese
all turquoise|tutto in turchese
violet|violetto
all violet|tutto in violetto
lavender|lavanda
all lavender|tutto in lavanda
lilac|lilla
all lilac|tutto in lilla
magenta|magenta
all magenta|tutto in magenta
teal|verde petrolio
all teal|tutto in verde petrolio
cyan|ciano
all cyan|tutto in ciano
grey|grigio
all grey|tutto in grigio
shaded|ombreggiato
all italic|tutto in corsivo
all shaded|tutto ombreggiato
olive|verde oliva
all olive|tutto in verde oliva
yellow|giallo
all yellow|tutto in giallo
light red|rosso chiaro
all light red|tutto in rosso chiaro
light green|verde chiaro
all light green|tutto in verde chiaro
light blue|blu chiaro
all light blue|tutto in blu chiaro
light orange|arancione chiaro
all light orange|tutto in arancione chiaro
light brown|marrone chiaro
all light brown|tutto in marrone chiaro
light purple|viola chiaro
all light purple|tutto in viola chiaro
light pink|rosa chiaro
all light pink|tutto in rosa chiaro
light turquoise|turchese chiaro
all light turquoise|tutto in turchese chiaro
light yellow|giallo chiaro
all light yellow|tutto in giallo chiaro
dark red|rosso scuro
all dark red|tutto in rosso scuro
dark green|verde scuro
all dark green|tutto in verde scuro
dark blue|blu scuro
all dark blue|tutto in blu scuro
dark orange|arancione scuro
all dark orange|tutto in arancione scuro
dark brown|marrone scuro
all dark brown|tutto in marrone scuro
dark purple|viola scuro
all dark purple|tutto in viola scuro
dark pink|rosa scuro
all dark pink|tutto in rosa scuro
dark turquoise|turchese scuro
all dark turquoise|tutto in turchese scuro
dark yellow|giallo scuro
all dark yellow|tutto in giallo scuro
all bold|tutto in grassetto
all numbers bold|tutti i numeri in grassetto
all numbers italic|tutti i numeri in corsivo
struck out|barrato
end struck out|fine del testo barrato
the same author or authors|stesso autore o stessi autori
reference|riferimento
references|riferimenti
badge:|distintivo:
ORCID|ORCID
Creative Commons|Creative Commons
labels|etichette
labels:|etichette:
labels in|etichette su
labels on the left:|etichette a sinistra:
labels above:|etichette in alto:
labels above all:|etichette sopra tutto:
above all:|sopra tutto:
below all:|sotto tutto:
between them:|tra di loro:
on the left:|a sinistra:
in the middle:|al centro:
on the right:|a destra:
at the top left:|in alto a sinistra:
at the top right:|in alto a destra:
at the bottom left:|in basso a sinistra:
at the bottom right:|in basso a destra:
above:|in alto:
below:|in basso:
numbers in|numeri su
other number|altro numero
other numbers|altri numeri
the number|il numero
the other number|l'altro numero
from left to right|da sinistra a destra
from top to bottom|dall'alto in basso
from bottom to top|dal basso in alto
value|valore
values|valori
line|linea
lines|linee
other line|altra linea
other lines|altre linee
other parts|altre parti
other lines are not told|altre linee non sono descritte
the lines and arrows are not told|le linee e le frecce non sono descritte
other lines and arrows are not told|altre linee e frecce non sono descritte
other signs are not told|altri segni non sono riportati
other parts are not told|altre parti non sono descritte
name not told|nome non riportato
the legend is not told|la legenda non è descritta
there may be more words|possono esserci altre parole
up to|fino a
loops from a label to itself|cappi da un'etichetta a sé stessa
loop from a label to itself|cappio da un'etichetta a sé stessa
the numbers are not told|i numeri non sono riportati
other numbers are not told|altri numeri non sono riportati
other words are not told|altre parole non sono riportate
the labels are not told|le etichette non sono riportate
not told:|non descritto:
other labels|altre etichette
other labels:|altre etichette:
another label:|altra etichetta:
lines and arrows|linee e frecce
other lines and arrows|altre linee e frecce
arrows and other lines|frecce e altre linee
other arrows and other lines|altre frecce e linee
other signs|altri segni
other values|altri valori
values and error bars|valori e barre di errore
other values and error bars|altri valori e barre di errore
error bars|barre di errore
pictures|immagini
what is plotted|ciò che è rappresentato
how they belong together|che cosa corrisponde a che cosa
pictures are not told|le immagini non sono descritte
panel|pannello
panels, not told apart|pannelli, non descritti separatamente
coloured areas|aree colorate
coloured areas are not told|le aree colorate non sono descritte
bars are not told|le barre non sono descritte
marked points|punti segnati
marked points are not told|i punti segnati non sono descritti
a marked point|un punto segnato
a marked point is not told|un punto segnato non è descritto
a circle|un cerchio
a circle is not told|un cerchio non è descritto
how they belong together is not told|non è indicato che cosa corrisponde a che cosa
in all|in tutto
between the labels, not told one by one|tra le etichette, non descritte singolarmente
the values are not told|i valori non sono riportati
the bars stand one on another|le barre sono impilate
other values are not told|altri valori non sono riportati
the values and error bars are not told|i valori e le barre di errore non sono riportati
other values and error bars are not told|altri valori e le barre di errore non sono riportati
error bars are not told|le barre di errore non sono riportate
what is plotted is not told|ciò che è rappresentato non è descritto
other labels are not told|altre etichette non sono riportate
among them|tra cui
the lines are not told|le linee non sono descritte
arrow is not told|freccia non è descritta
arrows are not told|frecce non sono descritte
other arrow is not told|altra freccia non è descritta
other arrows are not told|altre frecce non sono descritte
arrow and other lines are not told|freccia e altre linee non sono descritte
arrows and other lines are not told|frecce e altre linee non sono descritte
other arrow and other lines are not told|altra freccia e altre linee non sono descritte
other arrows and other lines are not told|altre frecce e altre linee non sono descritte
arrows|frecce
other arrow|altra freccia
other arrows|altre frecce
two-way arrow|freccia nei due sensi
two-way arrows|frecce nei due sensi
other two-way arrow|altra freccia nei due sensi
other two-way arrows|altre frecce nei due sensi
plot|curva
plots|curve
other plot|altra curva
other plots|altre curve
bars|barre
bars in|barre in
series|serie
points|punti
coloured area|area colorata
mesh|reticolo
through|per
between the labels|tra le etichette
joined to|collegato a
and labelled|e con l'etichetta
arrow to the right|freccia verso destra
arrow to the left|freccia verso sinistra
arrow upwards|freccia verso l'alto
arrow downwards|freccia verso il basso
at its end|all'estremità
accepting|accettante
accepting:|accettante:
node:|nodo:
nodes:|nodi:
vertical line|linea verticale
inverted capital U|U maiuscola rovesciata
inverted capital V|V maiuscola rovesciata
inverted capital T|T maiuscola rovesciata
horizontal line|linea orizzontale
normal order of|ordinamento normale di
end normal order|fine ordinamento normale
subject to|soggetto a
with respect to|rispetto a
is set to|è posto uguale a
acts on|agisce su
is acted on by|sotto l'azione di
empty-set sign|segno di insieme vuoto
double tilde|doppia tilde
is compactly contained in|è contenuto con compattezza in
`,
};
