/** What is told of formulas and pictures in French: tongue.js. The words are those MathCAT has where it says the same, and those of a lecture where it does not. */
const FACES = { mirrored: 'en miroir', capital: 'majuscule', bold: 'gras', script: 'calligraphique', handwritten: 'manuscrit', fraktur: 'gothique', blackboard: 'ajouré', variant: 'variante', 'sans-serif': 'sans empattement', typewriter: 'machine à écrire', upright: 'droit', calligraphic: 'calligraphique', italic: 'italique', final: 'final' };
const GREEK = { alpha: 'alpha', beta: 'bêta', gamma: 'gamma', delta: 'delta', epsilon: 'epsilon', zeta: 'zêta', eta: 'êta', theta: 'thêta', iota: 'iota', kappa: 'kappa', lambda: 'lambda', mu: 'mu', nu: 'nu', xi: 'xi', omicron: 'omicron', pi: 'pi', rho: 'rhô', sigma: 'sigma', tau: 'tau', upsilon: 'upsilon', phi: 'phi', chi: 'chi', psi: 'psi', omega: 'oméga' };
const LE = /^(?:produit|coproduit|et|ou|non|point|max|min|sup|inf)/;

/** The marks of a legend; whether they are feminine. */
const SHAPES = { line: ['ligne', true], square: ['carré'], rectangle: ['rectangle'], circle: ['cercle'], triangle: ['triangle'], diamond: ['losange'], 'check mark': ['coche', true], cross: ['croix', true] };
const COLOURS = { red: ['rouge'], orange: ['orange'], yellow: ['jaune'], green: ['vert', 'verte'], turquoise: ['turquoise'], blue: ['bleu', 'bleue'], purple: ['violet', 'violette'], pink: ['rose'], brown: ['marron'] };
const LOOKS = { dashed: ['à tirets'], dotted: ['pointillé', 'pointillée'], 'dash-dotted': ['à points et tirets'], open: ['vide'] };
const agreed = ([one, other], isFeminine) => (isFeminine && other) || one;

module.exports = {
  /** "dark red dashed line with an open circle" by its parts: { shade, colour, looks, shape, mark }, the mark being such parts again. */
  key: ({ shade, colour, looks, shape, mark }) => {
    const [noun, isFeminine] = SHAPES[shape];
    // a colour with a shade does not agree: une ligne bleu clair
    const tint = colour && (shade ? `${COLOURS[colour][0]} ${{ light: 'clair', dark: 'foncé' }[shade]}` : agreed(COLOURS[colour], isFeminine));
    const inner = mark && `avec ${SHAPES[mark.shape][1] ? 'une' : 'un'} ${[SHAPES[mark.shape][0], ...mark.looks.map((l) => agreed(LOOKS[l], SHAPES[mark.shape][1]))].join(' ')}`;
    return [noun, tint, ...looks.map((l) => agreed(LOOKS[l], isFeminine)), inner].filter(Boolean).join(' ');
  },
  greek: (word) => (Object.hasOwn(GREEK, word) ? GREEK[word] : null),
  letter: (name, faces) => [name, ...(faces.includes('capital') ? [FACES.capital] : []), ...faces.filter((f) => f !== 'capital').map((f) => FACES[f])].join(' '),
  withArticle: (noun) => (/^(?:union|intersection|intégrale)/.test(noun) ? `l'${noun}` : LE.test(noun) || !/^(?:somme|limite|double|triple)/.test(noun) ? `le ${noun}` : `la ${noun}`),
  /** The article behind a word: "du produit". */
  joined: (word, noun) => { const [, article, rest] = /^(les?) (.*)$/s.exec(noun) || []; const other = { 'de le': 'du', 'de les': 'des', 'à le': 'au', 'à les': 'aux' }[`${word} ${article}`]; return other && `${other} ${rest}`; },
  /** What the web page and the links of the PDF say by themselves. */
  page: { contents: 'Table des matières', skip: 'Aller au texte', notes: 'Notes', note: 'Note', noteOf: (label) => `note ${label}`, mark: 'Repère', back: 'Retour au texte', cited: (i, n) => `Retour à la citation ${i} sur ${n}`, formula: 'Formule', code: 'Code', table: 'Tableau', scrolls: (name) => `${name}, défilable`, description: 'Description de l’image', untitled: 'Sans titre', field: 'Champ', linkTo: 'Lien vers', link: 'Lien', here: 'destination dans ce document' },
  /** An arrow of a diagram that looks two ways: dashed and hooked. */
  drawn: { arrow: 'flèche', line: 'ligne', from: 'de', and: 'et', dashed: 'à tirets', dotted: 'pointillée', hooked: 'à crochet', 'two-headed': 'à deux pointes', tailed: 'à queue', double: 'double', 'two-way': 'à double sens', wavy: 'ondulée', 'maps-to': 'à talon' },
  /** What MathCAT has the name of another sign for, or none: tongue.js. */
  misnamed: { letters: /[ℑ]/u, signs: /[\\⊤⨁⨂↦¨]/u, isOver: false },
  /** The dot that stands for a thing left open, beside a comma. */
  place: 'point médian',
  /** Its French says "divisé par" for every slash. */
  dividesAtSlash: true,
  tends: 'tend vers',
  saysTimes: true,
  limits: { and: 'et', over: 'sur', from: 'de', to: 'à', as: 'quand', goesTo: 'tend vers', above: 'au-dessus de' },
  /** Behind how often a label stands there: (3 times). */
  sign: 'signe',
  times: 'fois',
  alone: { equals: 'signe égal', 'composed with': 'composition' },
  // C(n, k) is "k parmi n"
  swapsChoice: true,
  root: (degree) => `racine ${degree}-ième de`,
  negated: (said) => (/^est /.test(said) ? said.replace(/^est /, "n'est pas ") : `non ${said}`),
  withoutIs: (said) => said.replace(/^(?:est|suit) /, ''),
  micro: (unit) => `micro${unit}`,
  ordinal: (word) => `${word}-ième`,
  /** Units behind a number, one and many. */
  units: { meter: ['mètre', 'mètres'], second: ['seconde', 'secondes'], gram: ['gramme', 'grammes'], kelvin: ['kelvin', 'kelvins'], ampere: ['ampère', 'ampères'], volt: ['volt', 'volts'], watt: ['watt', 'watts'], joule: ['joule', 'joules'], newton: ['newton', 'newtons'], tesla: ['tesla', 'teslas'], coulomb: ['coulomb', 'coulombs'], farad: ['farad', 'farads'], henry: ['henry', 'henrys'], liter: ['litre', 'litres'], hertz: ['hertz', 'hertz'], pascal: ['pascal', 'pascals'], electronvolt: ['électronvolt', 'électronvolts'], mole: ['mole', 'moles'], parsec: ['parsec', 'parsecs'], year: ['an', 'ans'], radian: ['radian', 'radians'], steradian: ['stéradian', 'stéradians'], jansky: ['jansky', 'janskys'], erg: ['erg', 'ergs'], hour: ['heure', 'heures'], minute: ['minute', 'minutes'], arcsecond: ["seconde d'arc", "secondes d'arc"], arcminute: ["minute d'arc", "minutes d'arc"], ohm: ['ohm', 'ohms'], barn: ['barn', 'barns'] },
  prefixed: (prefix, unit) => ({ mega: 'méga', tera: 'téra', peta: 'péta', deci: 'déci' }[prefix] || prefix) + unit,
  per: (unit) => `par ${unit}`,
  words: `
equals|égale
is equal to|égale
plus|plus
minus|moins
plus or minus|plus ou moins
minus or plus|moins ou plus
times|fois
cross|croix
dot|point
star|étoile
divided by|divisé par
over|sur
slash|barre oblique
backslash|barre oblique inverse
double slash|double barre oblique
double backslash|double barre oblique inverse
is less than|inférieur à
is greater than|supérieur à
less than|inférieur à
greater than|supérieur à
is less than or equal to|inférieur ou égal à
is greater than or equal to|supérieur ou égal à
less than or equal to|inférieur ou égal à
greater than or equal to|supérieur ou égal à
is not equal to|différent de
is not less than|non inférieur à
is not greater than|non supérieur à
is approximately|environ
is about|environ
approximately|environ
is approximately equal to|approximativement égal à
is approximately or equal to|approximativement ou exactement égal à
is identical to|identique à
is equivalent to|équivalent à
is equivalent or isomorphic to|équivalent ou isomorphe à
is conjugate to|conjugué à
is similar to|semblable à
is similar or equal to|semblable ou égal à
is congruent to|congru à
is isomorphic to|isomorphe à
is prime|est premier
annuity symbol|symbole d’annuité
candrabindu|Candrabindu
corner|coin
turned comma|virgule retournée
bridge|pont
hook|crochet
curved arrow|flèche courbe
double vertical bar double left turnstile|double barre verticale double taquet gauche
integral with square|intégrale avec carré
open angle bracket with bar|chevron gauche avec barre
close angle bracket with bar|chevron droit avec barre
circle with horizontal bar|cercle avec barre horizontale
integral with double stroke|intégrale à double trait
big double wedge|grand double wedge
big double vee|grand double wedge renversé
clockwise contour integral|intégrale de contour dans le sens horaire
anticlockwise contour integral|intégrale de contour dans le sens antihoraire
fat semicolon|point-virgule gras
barred left tack|taquet gauche barré
left multimap|multi-application vers la gauche
left double arrow|flèche double vers la gauche
cent sign|symbole du cent
dotless i|i sans point
dotless j|j sans point
stroke|trait
turned Y|Y retourné
precedes or is similar to|précède ou est semblable à
succeeds or is similar to|succède à ou est semblable à
union with dot|union avec point
and is prime|et est premier
is left adjoint to|adjoint à gauche de
derives and is|prouve et est
derived from|prouvé par
is proportional to|proportionnel à
is asymptotically equal to|asymptotiquement égal à
is asymptotically equivalent to|asymptotiquement équivalent à
is distributed as|suit la loi
is indifferent to|indifférent à
is distributed as, or similar to,|suit la loi, ou semblable à,
scales as|varie comme
is up to constants at most|à une constante près au plus
is up to constants at least|à une constante près au moins
is up to constants equal to|à une constante près égal à
is much less than|très petit devant
is much greater than|très grand devant
much less than|très petit devant
much greater than|très grand devant
is very much less than|extrêmement petit devant
is very much greater than|extrêmement grand devant
is absolutely continuous with respect to|absolument continu par rapport à
is way below|loin sous
is less than or about|inférieur ou environ égal à
is greater than or about|supérieur ou environ égal à
is less than or greater than|inférieur ou supérieur à
is greater than or less than|supérieur ou inférieur à
is less than equal to or greater than|inférieur, égal ou supérieur à
is greater than equal to or less than|supérieur, égal ou inférieur à
less than above double line equal above greater than|plus petit au-dessus de égal au-dessus de plus grand
greater than above double line equal above less than|plus grand au-dessus de égal au-dessus de plus petit
is less than with dot|inférieur à avec point
is greater than with dot|supérieur à avec point
is less than, not equal to|inférieur et non égal à
is greater than, not equal to|supérieur et non égal à
is less than but not equal to|inférieur mais non égal à
is greater than but not equal to|supérieur mais non égal à
is less than but not equivalent to|inférieur mais non équivalent à
is greater than but not equivalent to|supérieur mais non équivalent à
is less than and not approximate|inférieur et non environ égal à
is greater than and not approximate|supérieur et non environ égal à
slanted equal to or less than|égal incliné ou inférieur à
slanted equal to or greater than|égal incliné ou supérieur à
is less than or equal to, with a dot,|inférieur ou égal à, avec un point,
is greater than or equal to, with a dot,|supérieur ou égal à, avec un point,
curly greater than|plus grand courbe
curly less than|plus petit courbe
curly greater than or equal to|plus grand courbe ou égal
curly less than or equal to|plus petit courbe ou égal
is preferred to|est préféré à
is less preferred than|est moins préféré que
is at least as preferred as|est au moins aussi préféré que
is at most as preferred as|est au plus aussi préféré que
is better than|meilleur que
is worse than|moins bon que
is at least as good as|est au moins aussi bon que
is at most as good as|est au plus aussi bon que
dominates|domine
is dominated by|est dominé par
strictly dominates|domine strictement
is strictly dominated by|est strictement dominé par
majorizes|majorise
is majorized by|est majorisé par
is finer than|plus fin que
is coarser than|plus grossier que
is finer than or equal to|plus fin ou égal à
is coarser than or equal to|plus grossier ou égal à
precedes, with a dot,|précède, avec un point,
succeeds, with a dot,|succède à, avec un point,
is covered by|est couvert par
covers|couvre
is strictly majorized by|est strictement majorisé par
strictly majorizes|majorise strictement
precedes|précède
succeeds|succède à
precedes or equals|précède ou égale
succeeds or equals|succède à ou égale
does not precede|ne précède pas
does not succeed|ne succède pas à
precedes or is about|précède ou est environ
succeeds or is about|succède à ou est environ
precedes but is not equal to|précède mais n'est pas égal à
succeeds but is not equal to|succède à mais n'est pas égal à
precedes, not equal to,|précède, non égal à,
succeeds, not equal to,|succède à, non égal à,
precedes but is not equivalent to|précède mais n'est pas équivalent à
succeeds but is not equivalent to|succède à mais n'est pas équivalent à
precedes above not almost equal to|précède au-dessus de non environ égal à
succeeds above not almost equal to|succède à au-dessus de non environ égal à
equals or precedes|égale ou précède
equals or succeeds|égale ou succède à
is an elementary submodel of|est un sous-modèle élémentaire de
is of the same order as|du même ordre que
is defined as|défini comme
defines|définit
corresponds to|correspond à
is geometrically equal to|géométriquement égal à
is approximately equal to or the image of|approximativement égal à ou l'image de
is the image of or approximately equal to|est l'image de ou approximativement égal à
equals, with a dot above,|égal à, avec un point au-dessus,
equals, with a dot below,|égal à, avec un point au-dessous,
equals, with a ring above,|égal à, avec un rond au-dessus,
equals, with a ring in it,|égal à, avec un rond dedans,
equals, with a v above,|égal à, avec un v au-dessus,
equals, with an arc above,|égal à, avec un arc au-dessus,
equals, with a star above,|égal à, avec une étoile au-dessus,
equals, with a tilde above,|égal à, avec un tilde au-dessus,
equals, with a bump,|égal à, avec une bosse,
equals, with two bumps,|égal à, avec deux bosses,
equals sign with tilde|signe égal avec tilde
similar-or-equal sign|signe semblable ou égal
is congruent, not equal to,|congru, non égal à,
reversed tilde|tilde renversé
reversed tilde equals|tilde renversé égal
reversed similar to|semblable renversé à
reversed similar or equal to|semblable renversé ou égal à
minus over tilde|moins au-dessus de tilde
triple tilde|triple tilde
is transverse to|transverse à
is not perpendicular to|non perpendiculaire à
is perpendicular to|perpendiculaire à
perpendicular to|perpendiculaire à
perpendicular|perpendiculaire
perpendicular sign|signe perpendiculaire
perp|orthogonal
is singular to|singulier par rapport à
is parallel to|parallèle à
is not parallel to|non parallèle à
parallel to|parallèle à
parallel|parallèle
equal and parallel to|égal et parallèle à
exactly divides|divise exactement
divides|divise
does not divide|ne divise pas
is independent of|indépendant de
is not independent of|non indépendant de
converges weakly to|converge faiblement vers
converges in distribution to|converge en loi vers
is a subgroup of|est un sous-groupe de
is a normal subgroup of|est un sous-groupe distingué de
is a partition of|est une partition de
satisfies|satisfait
supports|soutient
does not satisfy|ne satisfait pas
does not support|ne soutient pas
forces|force
does not force|ne force pas
proves|prouve
does not prove|ne prouve pas
models|satisfait
does not model|ne satisfait pas
asserts|affirme
between|entre
in|dans
not in|pas dans
contains|contient
does not contain|ne contient pas
is a subset of|inclus dans
is a subset of or equal to|inclus dans ou égal à
is a superset of|est un sur-ensemble de
is a superset of or equal to|est un sur-ensemble de ou égal à
is a proper subset of|strictement inclus dans
is a proper superset of|est un sur-ensemble strict de
is not a subset of|non inclus dans
is not a subset of or equal to|ni inclus dans ni égal à
is not a superset of|n'est pas un sur-ensemble de
is not a superset of or equal to|ni un sur-ensemble de ni égal à
double subset|double inclusion
double superset|double inclusion inverse
square subset|sous-ensemble carré
square superset|sur-ensemble carré
square subset or equal|sous-ensemble carré ou égal
square superset or equal|sur-ensemble carré ou égal
square subset, not equal|sous-ensemble carré, non égal
square superset, not equal|sur-ensemble carré, non égal
union|union
intersection|intersection
the union of|la réunion de
the intersection of|l'intersection de
double intersection|double intersection
double union|double union
intersection with dot|intersection avec point
disjoint union|union disjointe
square union|union carrée
square intersection|intersection carrée
double square union|double union carrée
double square intersection|double intersection carrée
set minus|privé de
the empty set|l'ensemble vide
and|et logique
or|ou logique
not|non
double wedge|double wedge
double vee|double wedge renversé
double barred wedge|wedge à double barre
wedge with a dot|wedge avec point
vee with a dot|wedge renversé avec point
curly wedge|wedge courbe
curly vee|wedge courbe renversé
nand|non-et
wedge|wedge
vee|wedge renversé
exclusive or|ou exclusif
reversed not|non renversé
for all|pour tout
there exists|il existe
there exists a unique|il existe un unique
there is no|il n'existe pas de
therefore|donc
because|parce que
where|où
such that|tel que
given|sachant
bottom|bottom
top|top
implies|implique
does not imply|n'implique pas
is implied by|est impliqué par
if and only if|si et seulement si
not if and only if|non équivalent à
strictly implies|implique strictement
is strictly implied by|est strictement impliqué par
linear implication|implication linéaire
complement|complément
to|vers
does not converge weakly to|ne converge pas faiblement vers
does not go to|ne va pas vers
the number of|le nombre de
is of the order of|est de l'ordre de
goes to, as|va vers, quand
goes to|va vers
from above|par valeurs supérieures
from below|par valeurs inférieures
leads to|mène à
maps to|a pour image
maps from|est l'image de
maps onto|se surjecte sur
embeds into|s'injecte dans
does not embed into|ne s'injecte pas dans
restricted to|restreint à
in equilibrium with|en équilibre avec
yields|donne
does not yield|ne donne pas
arrow|flèche
right arrow|flèche vers la droite
left arrow|flèche vers la gauche
up arrow|flèche vers le haut
down arrow|flèche vers le bas
left right arrow|flèche vers la gauche et la droite
up down arrow|flèche vers le haut et le bas
up right arrow|flèche vers le haut à droite
up left arrow|flèche vers le haut à gauche
down right arrow|flèche vers le bas à droite
down left arrow|flèche vers le bas à gauche
double arrow|flèche double vers la droite
right double arrow|flèche double vers la droite
double left arrow|flèche double vers la gauche
double up arrow|flèche double vers le haut
double down arrow|flèche double vers le bas
double up down arrow|flèche double vers le haut et le bas
double up right arrow|flèche double vers le haut à droite
double down right arrow|flèche double vers le bas à droite
double up left arrow|flèche double vers le haut à gauche
double down left arrow|flèche double vers le bas à gauche
triple right arrow|flèche triple vers la droite
triple left arrow|flèche triple vers la gauche
triple up arrow|flèche triple vers le haut
triple down arrow|flèche triple vers le bas
right arrow with stroke|flèche barrée vers la droite
left arrow with stroke|flèche barrée vers la gauche
left right arrow with stroke|flèche barrée vers la gauche et la droite
dashed arrow|flèche à tirets
dashed right arrow|flèche à tirets vers la droite
dashed left arrow|flèche à tirets vers la gauche
dashed up arrow|flèche à tirets vers le haut
dashed down arrow|flèche à tirets vers le bas
hooked arrow|flèche à crochet
two-headed arrow|flèche à deux pointes
two-headed left arrow|flèche à deux pointes vers la gauche
two-headed up arrow|flèche à deux pointes vers le haut
two-headed down arrow|flèche à deux pointes vers le bas
maps-to arrow|flèche d'application
equilibrium arrow|flèche d'équilibre
right arrow with tail|flèche vers la droite avec queue
left arrow with tail|flèche vers la gauche avec queue
left arrow with hook|flèche vers la gauche avec crochet
right arrow with hook|flèche vers la droite avec crochet
left arrow with loop|flèche vers la gauche avec boucle
right arrow with loop|flèche vers la droite avec boucle
up right arrow with hook|flèche vers le haut à droite avec crochet
up left arrow with hook|flèche vers le haut à gauche avec crochet
down right arrow with hook|flèche vers le bas à droite avec crochet
down left arrow with hook|flèche vers le bas à gauche avec crochet
left right wave arrow|flèche ondulée vers la gauche et la droite
wavy left arrow|flèche ondulée vers la gauche
wavy right arrow|flèche ondulée vers la droite
long wavy right arrow|longue flèche ondulée vers la droite
arrow turning left|flèche tournant à gauche
arrow turning right|flèche tournant à droite
down arrow turning left|flèche vers le bas tournant à gauche
down arrow turning right|flèche vers le bas tournant à droite
up arrow with tip left|flèche vers le haut à pointe gauche
up arrow with tip right|flèche vers le haut à pointe droite
up arrow from a bar|flèche vers le haut depuis une barre
down arrow from a bar|flèche vers le bas depuis une barre
open right arrow|flèche ouverte vers la droite
open left arrow|flèche ouverte vers la gauche
open left right arrow|flèche ouverte vers la gauche et la droite
arrow up right and down left|flèche vers le haut à droite et le bas à gauche
arrow up left and down right|flèche vers le haut à gauche et le bas à droite
clockwise circle arrow|flèche circulaire dans le sens horaire
anticlockwise circle arrow|flèche circulaire dans le sens antihoraire
two right arrows|deux flèches vers la droite
two left arrows|deux flèches vers la gauche
two up arrows|deux flèches vers le haut
two down arrows|deux flèches vers le bas
left and right arrows|flèches vers la gauche et vers la droite
right and left arrows|flèches vers la droite et vers la gauche
up and down arrows|flèches vers le haut et vers le bas
down and up arrows|flèches vers le bas et vers le haut
right harpoon|harpon vers la droite
left harpoon|harpon vers la gauche
right harpoon down|harpon inférieur vers la droite
left harpoon down|harpon inférieur vers la gauche
up harpoon|harpon vers le haut
down harpoon|harpon vers le bas
down harpoon left|harpon gauche vers le bas
right and left harpoons|harpons vers la droite et la gauche
left and right harpoons|harpons vers la gauche et la droite
up and down harpoon|harpon vers le haut et le bas
up and down harpoons|harpons vers le haut et le bas
down and up harpoons|harpons vers le bas et le haut
left up right down harpoon|harpon gauche haut, droite bas
left down right up harpoon|harpon gauche bas, droite haut
two left harpoons|deux harpons vers la gauche
two right harpoons|deux harpons vers la droite
two up harpoons|deux harpons vers le haut
two down harpoons|deux harpons vers le bas
lightning bolt|éclair
infinity|infini
partial|d rond
nabla|nabla
nabla squared|nabla au carré
sum|somme
product|produit
coproduct|coproduit
integral|intégrale
contour integral|intégrale de contour
double integral|intégrale double
triple integral|intégrale triple
quadruple integral|intégrale quadruple
multiple integral|intégrale multiple
surface integral|intégrale de surface
volume integral|intégrale de volume
mean integral|intégrale moyenne
slashed integral|intégrale barrée
circulation integral|intégrale de circulation
clockwise integral|intégrale dans le sens horaire
anticlockwise integral|intégrale dans le sens antihoraire
upper integral|intégrale supérieure
lower integral|intégrale inférieure
sum integral|somme-intégrale
sum modulo two|somme modulo deux
integral with intersection|intégrale avec intersection
integral with union|intégrale avec union
integral with a times sign|intégrale avec signe fois
tensor product|produit tensoriel
direct sum|somme directe
tensor|tensoriel
composed with|composé avec
concatenated with|concaténé avec
circle|cercle
equals in distribution|égale en loi
pushforward|mesure image
caret|accent circonflexe
circle sign|signe cercle
elementwise times|fois, élément par élément,
circled dot|point cerclé
circled plus|plus cerclé
circled minus|moins cerclé
circled times|fois cerclé
circled slash|barre oblique cerclée
circled backslash|barre oblique inverse cerclée
circled star|étoile cerclée
circled ring|rond cerclé
circled dash|tiret cerclé
circled bar|barre cerclée
circled equals|égal cerclé
circled division|division cerclée
circled less than|plus petit cerclé
circled greater than|plus grand cerclé
circled|cerclé
boxed plus|plus encadré
boxed minus|moins encadré
boxed times|fois encadré
boxed dot|point encadré
boxed star|étoile encadrée
boxed slash|barre oblique encadrée
boxed backslash|barre oblique inverse encadrée
boxed circle|cercle encadré
boxed square|carré encadré
box divided in two|cadre divisé en deux
left semidirect product|produit semi-direct à gauche
right semidirect product|produit semi-direct à droite
wreath product|produit en couronne
shuffle product|produit de mélange
interior product|produit intérieur
right interior product|produit intérieur à droite
Hermitian conjugate|conjugué hermitien
original of|original de
image of|image de
multimap|multi-application
double multimap|double multi-application
monus|monus
dot plus|plus avec point
minus with a dot below|moins avec point au-dessous
times with a dot|fois avec point
division times|fois de division
join|jointure
meet|borne inférieure
relative to|par rapport à
convolved with|convolé avec
interleaved with|entrelacé avec
interleaving|entrelacement
par|par
proportion|proportion
dash colon|tiret deux-points
restricted|restreint
dual|dual
transpose|transposée
dagger|dague
double dagger|double dague
prime|prime
double prime|seconde
triple prime|tierce
back prime|prime renversé
reversed prime|prime renversé
upper shriek|point d'exclamation supérieur
lower shriek|point d'exclamation inférieur
hash|dièse
asterisk|astérisque
bullet|puce
root|racine
bar|barre
hat|chapeau
check|caron
breve|brève
vector|vecteur
tilde|tilde
tilde sign|signe tilde
acute|accent aigu
grave|accent grave
double dot|deux points au-dessus
triple dot|trois points au-dessus
four dots|quatre points au-dessus
ring|rond en chef
arc|arc
indent|retrait
italic|italique
underlined|souligné
underscore|tiret bas
with stroke|barré
factorial|factorielle
double factorial|double factorielle
exclamation mark|point d'exclamation
question mark|point d'interrogation
percent|pour cent
per mille|pour mille
degrees|degrés
degrees Celsius|degrés Celsius
degrees Fahrenheit|degrés Fahrenheit
angle|angle
measured angle|angle mesuré
spherical angle|angle sphérique
right angle|angle droit
diameter|diamètre
diameter or average|diamètre ou moyenne
ell|l
h bar|h barre
Weierstrass p|p de Weierstrass
turned G|G retourné
turned F|F retourné
eth|eth
digamma|digamma
aleph|aleph
beth|beth
gimel|gimel
daleth|daleth
lambda bar|lambda barre
mho|mho
the sum|la somme
the integers|les entiers
imaginary unit|unité imaginaire
imaginary i|i imaginaire
the real part of|la partie réelle de
the imaginary part of|la partie imaginaire de
the signum of|le signe de
the Legendre symbol of|le symbole de Legendre de
the Jacobi symbol of|le symbole de Jacobi de
the Kronecker symbol of|le symbole de Kronecker de
end symbol|fin symbole
the transpose of|la transposée de
to the power|puissance
end power|fin puissance
end power,|fin puissance,
to the|puissance
squared|au carré
cubed|au cube
superscript|exposant
end superscript|fin exposant
left superscript|exposant gauche
left sub|indice gauche
sub|indice
mark|repère
envelope|enveloppe
open star|étoile ouverte
end sub|fin indice
quantity|quantité
end quantity|fin quantité
choose|parmi
multichoose|parmi avec répétition
the fraction|fraction
end fraction|fin fraction
with nothing|sans rien
the rule|règle
end rule|fin règle
without premise|sans prémisse
gives|donne
the square root of|racine carrée de
the cube root of|racine cubique de
end root|fin racine
boxed|encadré
end boxed|fin encadré
crossed out|barré
end crossed out|fin barré
becomes|devient
the part|la partie
end part|fin partie
labelled|avec l'étiquette
above|au-dessus
below|au-dessous
with|avec
with dot above|avec point au-dessus
with arrow above|avec flèche au-dessus
with left arrow above|avec une flèche vers la gauche au-dessus
with right arrow above|avec une flèche vers la droite au-dessus
with left right arrow above|avec flèche vers la gauche et la droite au-dessus
with diaeresis|avec tréma
with acute accent|avec accent aigu
with grave accent|avec accent grave
with circumflex|avec accent circonflexe
with cedilla|avec cédille
evaluated at|évalué en
evaluated from|évalué de
at|en
of|de
from|de
for|pour
end range|fin plage
if|si
otherwise|sinon
direct limit|limite directe
inverse limit|limite inverse
limit|limite
limit superior|limite supérieure
limit inferior|limite inférieure
a table of|tableau de
a matrix of|matrice de
with a line after column|avec un trait après la colonne
with a line after row|avec un trait après la ligne
and after row|et après la ligne
and column|et la colonne
and row|et la ligne
with a line between all columns|avec un trait entre toutes les colonnes
with a line between all rows|avec un trait entre toutes les lignes
and between all rows|et entre toutes les lignes
between all columns|entre toutes les colonnes
between all rows|entre toutes les lignes
rows|lignes
row|ligne
columns|colonnes
column|colonne
end table|fin tableau
end matrix|fin matrice
blank|vide
a value in|une valeur en
cases|cas
case|cas
end cases|fin cas
per minute|par minute
end brace|fin accolade
a diagram of boxes|diagramme de cases
a diagram of|diagramme de
end diagram|fin diagramme
one row|une ligne
after|après
free|libres
bra|bra
end bra|fin bra
ket|ket
end ket|fin ket
norm|norme
equation|équation
equations|équations
comment:|commentaire :
next|suivant
open paren|parenthèse gauche
close paren|parenthèse droite
paren|parenthèse
double paren|double parenthèse gauche
close double paren|double parenthèse droite
open double paren|double parenthèse gauche
open bracket|crochet gauche
close bracket|crochet droit
open double bracket|double crochet gauche
close double bracket|double crochet droit
open brace|accolade gauche
close brace|accolade droite
open double brace|double accolade gauche
close double brace|double accolade droite
open angle bracket|chevron gauche
close angle bracket|chevron droit
open double angle bracket|double chevron gauche
close double angle bracket|double chevron droit
open floor|partie entière gauche
close floor|partie entière droite
open ceiling|plafond gauche
close ceiling|plafond droit
open bag|délimiteur de multiensemble gauche
close bag|délimiteur de multiensemble droit
open moustache|moustache gauche
close moustache|moustache droite
open tortoise shell bracket|crochet en écaille gauche
close tortoise shell bracket|crochet en écaille droit
upper left corner|coin supérieur gauche
upper right corner|coin supérieur droit
lower left corner|coin inférieur gauche
lower right corner|coin inférieur droit
open quote|guillemet ouvrant
close quote|guillemet fermant
vertical bar|barre verticale
double vertical bar|double barre verticale
triple vertical bar|triple barre verticale
white bar|barre blanche
right turnstile|taquet droit
left tack|taquet gauche
turnstile with two vertical bars|taquet à deux barres verticales
Lie derivative|dérivée de Lie
pound sign|signe livre
double down tack|double taquet vers le bas
left double tack|double taquet gauche
double vertical bar double right turnstile|double barre verticale à double taquet droit
triple vertical bar right turnstile|triple barre verticale à taquet droit
negated double vertical bar double right turnstile|double barre verticale à double taquet droit niée
intercal|intercalaire
dot dot dot|points de suspension
dot dot|point point
vertical dots|points verticaux
diagonal dots|points en diagonale
rising diagonal dots|points en diagonale montante
comma|virgule
semicolon|point-virgule
colon|deux-points
period|point
point|virgule
dash|tiret
section sign|signe paragraphe
paragraph sign|pied-de-mouche
visible space|espace visible
at sign|arobase
ampersand|esperluette
copyright|copyright
close up|rapprocher
unknown symbol|symbole inconnu
apostrophe|apostrophe
pounds|livres
dollar|dollar
dollars|dollars
euro|euro
yen|yen
triangle|triangle
small|petit
small triangle|petit triangle
left triangle|triangle vers la gauche
right triangle|triangle vers la droite
down triangle|triangle vers le bas
left triangle or equal|triangle vers la gauche ou égal
right triangle or equal|triangle vers la droite ou égal
black triangle|triangle noir
black right triangle|triangle noir vers la droite
black left triangle|triangle noir vers la gauche
black down triangle|triangle noir vers le bas
square|carré
black square|carré noir
black circle|cercle noir
diamond|losange
black diamond|losange noir
diamond with a dot|losange avec point
lozenge|rhombe
black lozenge|rhombe noir
rectangle|rectangle
ellipse|ellipse
black ellipse|ellipse noire
check mark|coche
smile|sourire
frown|froncement
sharp|dièse musical
flat|bémol
natural|bécarre
Maltese cross|croix de Malte
dangerous bend|virage dangereux
clubs|trèfle
hearts|cœur
spades|pique
black hearts|cœur noir
white clubs|trèfle blanc
white spades|pique blanc
star of David|étoile de David
moon|lune
sun|soleil
Mercury|Mercure
Venus|Vénus
Earth|Terre
Mars|Mars
Jupiter|Jupiter
Saturn|Saturne
Uranus|Uranus
Neptune|Neptune
Pluto|Pluton
alternating current|courant alternatif
single bond|liaison simple
double bond|liaison double
triple bond|liaison triple
dotted bond|liaison en pointillés
end of proof|fin de la démonstration
tangential|tangentiel
sine|sinus
cosine|cosinus
tangent|tangente
cotangent|cotangente
natural log|logarithme népérien
determinant|déterminant
exponential|exponentielle
exponential of|exponentielle de
meters|mètres
seconds|secondes
grams|grammes
kelvins|kelvins
watts|watts
amperes|ampères
volts|volts
liters|litres
joules|joules
newtons|newtons
teslas|teslas
farads|farads
henries|henrys
hertz|hertz
coulombs|coulombs
pascals|pascals
radians|radians
arcseconds|secondes d'arc
arcminutes|minutes d'arc
moles|moles
molar|molaire
gauss|gauss
janskys|janskys
electronvolts|électronvolts
ohms|ohms
kilohms|kiloohms
megohms|mégaohms
barns|barns
hours|heures
minutes|minutes
gigaohms|gigaohms
teraohms|téraohms
milliohms|milliohms
nanoohms|nanoohms
picoohms|picoohms
microohms|microohms
asymptotic sign|signe asymptotique
equivalence sign|signe d'équivalence
isomorphism sign|signe d'isomorphisme
coproduct sign|signe de coproduit
parallel sign|signe parallèle
star sign|signe étoile
bowtie|nœud papillon
box|cadre
hyphen|trait d'union
multiset union|union de multiensembles
two-headed right arrow|flèche à deux pointes vers la droite
is right arrow with hook|flèche vers la droite avec crochet
is less than or similar to|inférieur ou semblable à
is greater than or similar to|supérieur ou semblable à
is linearly equivalent to|linéairement équivalent à
is majorised by|est majorisé par
does not dominate|ne domine pas
does not prove or equal|ne prouve pas ou égale
does not precede or equal|ne précède pas et n'égale pas
does not succeed or equal|ne succède pas à et n'égale pas
does not scale as|ne varie pas comme
does not majorize|ne majorise pas
does not strictly dominate|ne domine pas strictement
rewrites to|se réécrit en
turned subset of or equal to|inclusion tournée ou égal
slanted equals|égal incliné
is exact|exact
exact|exact
big wedge|grand wedge
big vee|grand wedge renversé
inverse|inverse
inverse transpose|transposée inverse
five-pointed star|étoile à cinq branches
superscript triangle down|triangle vers le bas en exposant
hyperbolic sine|sinus hyperbolique
hyperbolic cosine|cosinus hyperbolique
hyperbolic tangent|tangente hyperbolique
the absolute value of|valeur absolue de
end absolute value|fin valeur absolue
end norm|fin norme
end drawing|fin dessin
with repeating digit|avec chiffre périodique
with repeating digits|avec chiffres périodiques
the word sub|le mot sub
the word end|le mot end
the word over|le mot over
essential supremum|supremum essentiel
essential infimum|infimum essentiel
about|environ
slanted|oblique
equals with|égal, avec
probability|probabilité
trace|trace
inner|intérieur
an arrow|une flèche
another arrow|une autre flèche
the arrow labelled|la flèche étiquetée
the arrow from|la flèche de
the first arrow from|la première flèche de
the second arrow from|la deuxième flèche de
the third arrow from|la troisième flèche de
a point between|un point entre
arrow from|flèche de
dashed arrow from|flèche à tirets de
double arrow from|flèche double de
triple arrow from|flèche triple de
hooked arrow from|flèche à crochet de
arrow with a double head|flèche à pointe double
arrow with a double head from|flèche à pointe double de
tailed arrow from|flèche à queue de
two-way arrow from|flèche à double sens de
wavy arrow from|flèche ondulée de
maps-to arrow from|flèche d'application de
line from|ligne de
dashed line from|ligne à tirets de
double line from|ligne double de
wavy line from|ligne ondulée de
equal sign from|signe égal de
corner sign|signe de coin
itself|elle-même
each cell of row|chaque cellule de la ligne
each cell of column|chaque cellule de la colonne
to the next|à la suivante
to the one before|à la précédente
to the one below|à celle du dessous
to the one above|à celle du dessus
one-to-one|un à un
empty|vide
Figure|Figure
Table|Tableau
no description by the author yet|pas encore de description
its name in the source, no description by the author yet|son nom dans la source, pas encore de description
see the description of|voir la description de
the figure before it|la figure précédente
part|partie
drawing with arrows|dessin avec des flèches
drawing with the labels|dessin avec les étiquettes
drawing with the label|dessin avec l'étiquette
with arrows|avec des flèches
with the labels|avec les étiquettes
with the label|avec l'étiquette
drawing with title:|dessin avec titre :
drawing with|dessin avec
drawing without a description|dessin sans description
picture with the labels|image avec les étiquettes
picture with the label|image avec l'étiquette
picture with the words|image avec les mots
picture with the word|image avec le mot
picture with|image avec
the labels|les étiquettes
the label|l'étiquette
the words|les mots
the word|le mot
different labels|étiquettes différentes
many different labels|de nombreuses étiquettes différentes
title:|titre :
legend:|légende :
legend for all panels|légende de tous les panneaux
x axis:|axe x :
y axis:|axe y :
y axis on the right:|axe y à droite :
z axis:|axe z :
x axis|axe x
y axis|axe y
z axis|axe z
numbers|nombres
number|nombre
dotted arrow|flèche pointillée
dotted arrow from|flèche pointillée de
dotted line from|ligne pointillée de
thick arrow from|flèche épaisse de
thick line from|ligne épaisse de
thick dashed arrow from|flèche épaisse à tirets de
thick dashed line from|ligne épaisse à tirets de
thick dotted arrow from|flèche épaisse pointillée de
thick dotted line from|ligne épaisse pointillée de
thick two-way arrow from|flèche épaisse à double sens de
colour bar:|échelle de couleurs :
colour bar|échelle de couleurs
names|noms
name|nom
drawing with tree:|dessin avec arbre :
picture with tree:|image avec arbre :
drawing with a tree of|dessin avec un arbre de
tree:|arbre :
a tree of|un arbre de
nodes in|nœuds sur
levels|niveaux
under|sous
edge|arête
a node without words|un nœud sans mots
the label beginning|l'étiquette qui commence par
the first|le premier
the second|le deuxième
the third|le troisième
the fourth|le quatrième
the fifth|le cinquième
the sixth|le sixième
the seventh|le septième
the eighth|le huitième
the ninth|le neuvième
the tenth|le dixième
is at most a constant times|au plus une constante fois
is at least a constant times|au moins une constante fois
is at most a constant depending on|au plus une constante dépendant de
is at least a constant depending on|au moins une constante dépendant de
a picture|une image
the real part|partie réelle
the imaginary part|partie imaginaire
plus sign|signe plus
minus sign|signe moins
drawing:|dessin :
turnstile|taquet
presuperscript|exposant gauche
presubscript|indice gauche
modulo|modulo
equivalence|équivalence
equals sign|signe égal
cup|signe d'union
cap|signe d'intersection
subset sign|signe de sous-ensemble
superset sign|signe de sur-ensemble
subset or equal sign|signe de sous-ensemble ou égal
superset or equal sign|signe de sur-ensemble ou égal
boxed text|texte encadré
much-less-than sign|signe très inférieur
much-greater-than sign|signe très supérieur
back to|retour à
red|rouge
all red|tout en rouge
green|vert
all green|tout en vert
blue|bleu
all blue|tout en bleu
orange|orange
all orange|tout en orange
brown|marron
all brown|tout en marron
purple|violet
all purple|tout en violet
pink|rose
all pink|tout en rose
turquoise|turquoise
all turquoise|tout en turquoise
violet|violet
all violet|tout en violet
lavender|lavande
all lavender|tout en lavande
lilac|lilas
all lilac|tout en lilas
magenta|magenta
all magenta|tout en magenta
teal|bleu canard
all teal|tout en bleu canard
cyan|cyan
all cyan|tout en cyan
grey|gris
all grey|tout en gris
shaded|grisé
all italic|tout en italique
all shaded|tout grisé
olive|vert olive
all olive|tout en vert olive
yellow|jaune
all yellow|tout en jaune
light red|rouge clair
all light red|tout en rouge clair
light green|vert clair
all light green|tout en vert clair
light blue|bleu clair
all light blue|tout en bleu clair
light orange|orange clair
all light orange|tout en orange clair
light brown|marron clair
all light brown|tout en marron clair
light purple|violet clair
all light purple|tout en violet clair
light pink|rose clair
all light pink|tout en rose clair
light turquoise|turquoise clair
all light turquoise|tout en turquoise clair
light yellow|jaune clair
all light yellow|tout en jaune clair
dark red|rouge foncé
all dark red|tout en rouge foncé
dark green|vert foncé
all dark green|tout en vert foncé
dark blue|bleu foncé
all dark blue|tout en bleu foncé
dark orange|orange foncé
all dark orange|tout en orange foncé
dark brown|marron foncé
all dark brown|tout en marron foncé
dark purple|violet foncé
all dark purple|tout en violet foncé
dark pink|rose foncé
all dark pink|tout en rose foncé
dark turquoise|turquoise foncé
all dark turquoise|tout en turquoise foncé
dark yellow|jaune foncé
all dark yellow|tout en jaune foncé
all bold|tout en gras
all numbers bold|tous les nombres en gras
all numbers italic|tous les nombres en italique
struck out|barré
end struck out|fin du texte barré
the same author or authors|même auteur ou mêmes auteurs
reference|référence
references|références
badge:|badge :
ORCID|ORCID
Creative Commons|Creative Commons
labels|étiquettes
labels:|étiquettes :
labels in|étiquettes sur
labels on the left:|étiquettes à gauche :
labels above:|étiquettes en haut :
labels above all:|étiquettes au-dessus de tout :
above all:|au-dessus de tout :
below all:|au-dessous de tout :
between them:|entre eux :
on the left:|à gauche :
in the middle:|au milieu :
on the right:|à droite :
at the top left:|en haut à gauche :
at the top right:|en haut à droite :
at the bottom left:|en bas à gauche :
at the bottom right:|en bas à droite :
above:|en haut :
below:|en bas :
numbers in|nombres sur
other number|autre nombre
other numbers|autres nombres
the number|le nombre
the other number|l'autre nombre
from left to right|de gauche à droite
from top to bottom|de haut en bas
from bottom to top|de bas en haut
value|valeur
values|valeurs
line|ligne
lines|lignes
other line|autre ligne
other lines|autres lignes
other parts|autres parties
other lines are not told|d'autres lignes ne sont pas décrites
the lines and arrows are not told|les lignes et les flèches ne sont pas décrites
other lines and arrows are not told|d'autres lignes et flèches ne sont pas décrites
other signs are not told|d'autres signes ne sont pas donnés
other parts are not told|d'autres parties ne sont pas décrites
name not told|nom non donné
the legend is not told|la légende n'est pas décrite
there may be more words|il peut y avoir d’autres mots
up to|à
loops from a label to itself|boucles d'une étiquette à elle-même
loop from a label to itself|boucle d'une étiquette à elle-même
the numbers are not told|les nombres ne sont pas donnés
other numbers are not told|d'autres nombres ne sont pas donnés
other words are not told|d'autres mots ne sont pas donnés
the labels are not told|les étiquettes ne sont pas données
not told:|non décrit :
other labels|d'autres étiquettes
other labels:|autres étiquettes :
another label:|autre étiquette :
lines and arrows|lignes et flèches
other lines and arrows|d'autres lignes et flèches
arrows and other lines|flèches et d'autres lignes
other arrows and other lines|d'autres flèches et lignes
other signs|d'autres signes
other values|d'autres valeurs
values and error bars|valeurs et barres d'erreur
other values and error bars|d'autres valeurs et barres d'erreur
error bars|barres d'erreur
pictures|images
what is plotted|ce qui est tracé
how they belong together|ce qui va ensemble
pictures are not told|les images ne sont pas décrites
panel|panneau
panels, not told apart|panneaux, non décrits séparément
coloured areas|surfaces colorées
coloured areas are not told|les surfaces colorées ne sont pas décrites
bars are not told|les barres ne sont pas décrites
marked points|points marqués
marked points are not told|les points marqués ne sont pas décrits
a marked point|un point marqué
a marked point is not told|un point marqué n'est pas décrit
a circle|un cercle
a circle is not told|un cercle n'est pas décrit
how they belong together is not told|ce qui va ensemble n'est pas indiqué
in all|en tout
between the labels, not told one by one|entre les étiquettes, non décrites une par une
the values are not told|les valeurs ne sont pas données
the bars stand one on another|les barres sont empilées
other values are not told|d'autres valeurs ne sont pas données
the values and error bars are not told|les valeurs et les barres d'erreur ne sont pas données
other values and error bars are not told|d'autres valeurs et les barres d'erreur ne sont pas données
error bars are not told|les barres d'erreur ne sont pas données
what is plotted is not told|ce qui est tracé n'est pas décrit
other labels are not told|d'autres étiquettes ne sont pas données
among them|dont
the lines are not told|les lignes ne sont pas décrites
arrow is not told|flèche n'est pas décrite
arrows are not told|flèches ne sont pas décrites
other arrow is not told|autre flèche n'est pas décrite
other arrows are not told|autres flèches ne sont pas décrites
arrow and other lines are not told|flèche et d'autres lignes ne sont pas décrites
arrows and other lines are not told|flèches et d'autres lignes ne sont pas décrites
other arrow and other lines are not told|autre flèche et d'autres lignes ne sont pas décrites
other arrows and other lines are not told|autres flèches et d'autres lignes ne sont pas décrites
arrows|flèches
other arrow|autre flèche
other arrows|autres flèches
two-way arrow|flèche à double sens
two-way arrows|flèches à double sens
other two-way arrow|autre flèche à double sens
other two-way arrows|autres flèches à double sens
plot|courbe
plots|courbes
other plot|autre courbe
other plots|autres courbes
bars|barres
bars in|barres en
series|séries
points|points
coloured area|surface colorée
mesh|maillage
through|par
between the labels|entre les étiquettes
joined to|relié à
and labelled|et avec l'étiquette
arrow to the right|flèche vers la droite
arrow to the left|flèche vers la gauche
arrow upwards|flèche vers le haut
arrow downwards|flèche vers le bas
at its end|à son extrémité
accepting|acceptant
accepting:|acceptant :
node:|nœud :
nodes:|nœuds :
vertical line|ligne verticale
inverted capital U|U majuscule renversé
inverted capital V|V majuscule renversé
inverted capital T|T majuscule renversé
horizontal line|ligne horizontale
normal order of|ordre normal de
end normal order|fin ordre normal
subject to|sous la contrainte
with respect to|par rapport à
is set to|est fixé à
acts on|agit sur
is acted on by|sous l'action de
empty-set sign|signe ensemble vide
double tilde|double tilde
is compactly contained in|est relativement compact dans
`,
};
