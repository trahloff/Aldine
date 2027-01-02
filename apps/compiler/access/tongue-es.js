/** What is told of formulas and pictures in Spanish: tongue.js. The words are those MathCAT has where it says the same, and those of a lecture where it does not. */
const FACES = { mirrored: 'reflejada', capital: 'mayúscula', bold: 'negrita', script: 'caligráfica', handwritten: 'manuscrita', fraktur: 'gótica', blackboard: 'de doble trazo', variant: 'variante', 'sans-serif': 'sin remates', typewriter: 'de máquina', upright: 'recta', calligraphic: 'caligráfica', italic: 'cursiva', final: 'final' };
const GREEK = { alpha: 'alfa', beta: 'beta', gamma: 'gamma', delta: 'delta', epsilon: 'épsilon', zeta: 'zeta', eta: 'eta', theta: 'theta', iota: 'iota', kappa: 'kappa', lambda: 'lambda', mu: 'mu', nu: 'nu', xi: 'xi', omicron: 'ómicron', pi: 'pi', rho: 'rho', sigma: 'sigma', tau: 'tau', upsilon: 'ípsilon', phi: 'phi', chi: 'chi', psi: 'psi', omega: 'omega' };
/** The marks of a legend; whether they are feminine. */
const SHAPES = { line: ['línea', true], square: ['cuadrado'], rectangle: ['rectángulo'], circle: ['círculo'], triangle: ['triángulo'], diamond: ['rombo'], 'check mark': ['marca de verificación', true], cross: ['cruz', true] };
const COLOURS = { red: ['rojo', 'roja'], orange: ['naranja'], yellow: ['amarillo', 'amarilla'], green: ['verde'], turquoise: ['turquesa'], blue: ['azul'], purple: ['morado', 'morada'], pink: ['rosa'], brown: ['marrón'] };
const LOOKS = { dashed: ['discontinuo', 'discontinua'], dotted: ['de puntos'], 'dash-dotted': ['de puntos y rayas'], open: ['hueco', 'hueca'] };
const SHADES = { light: 'claro', dark: 'oscuro' };
const agreed = ([one, other], isFeminine) => (isFeminine && other) || one;
const LA = /^(?:suma|unión|intersección|doble|integral)/;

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
  withArticle: (noun) => `${LA.test(noun) ? 'la' : 'el'} ${noun}`,
  /** The article behind a word: "al límite". */
  joined: (word, noun) => (/^(?:a|de)$/.test(word) && noun.startsWith('el ') ? `${word}l${noun.slice(2)}` : null),
  /** What the web page and the links of the PDF say by themselves. */
  page: { contents: 'Índice', skip: 'Saltar al texto', notes: 'Notas', note: 'Nota', noteOf: (label) => `nota ${label}`, mark: 'Marca', back: 'Volver al texto', cited: (i, n) => `Volver a la cita ${i} de ${n}`, formula: 'Fórmula', code: 'Código', table: 'Tabla', scrolls: (name) => `${name}, desplazable`, description: 'Descripción de la imagen', untitled: 'Sin título', field: 'Campo', linkTo: 'Enlace a', link: 'Enlace', here: 'destino en este documento' },
  /** An arrow of a diagram that looks two ways: dashed and hooked. */
  drawn: { arrow: 'flecha', line: 'línea', from: 'de', and: 'y', dashed: 'discontinua', dotted: 'de puntos', hooked: 'con gancho', 'two-headed': 'de dos puntas', tailed: 'con cola', double: 'doble', 'two-way': 'en ambos sentidos', wavy: 'ondulada', 'maps-to': 'con barra' },
  tellsBoldDigits: true,
  /** What MathCAT has the name of another sign for, or none: tongue.js. */
  misnamed: { letters: /[ℬℰℱℋℐℒℳℛℊℯℴℓ\u{1D49C}-\u{1D503}\u{1D6A8}-\u{1D6E1}\u{1D71C}-\u{1D755}ℍℙℏħ\u{1D538}-\u{1D56B}\u{1D7D8}-\u{1D7E1}∇𝛁]/u, signs: /[\\∇⇔⟺↦⊤⨁⨂⪯⪰†‡★♯♭♮⌊⌋⌈⌉⟨⟩˙¨]/u, isOver: true, isLimit: true },
  tends: 'tiende a',
  saysTimes: true,
  namesSlash: true,
  limits: { and: 'y', over: 'sobre', from: 'desde', to: 'hasta', as: 'cuando', goesTo: 'tiende a', above: 'encima de' },
  /** Behind how often a label stands there: (3 times). */
  sign: 'signo',
  times: 'veces',
  alone: { equals: 'signo igual', 'composed with': 'composición' },
  root: (degree) => `raíz ${degree}-ésima de`,
  negated: (said) => `no ${said}`,
  withoutIs: (said) => said.replace(/^(?:es|está|se) /, ''),
  micro: (unit) => (/^metros?$/.test(unit) ? `micró${unit}` : `micro${unit}`),
  ordinal: (word) => `${word}-ésimo`,
  /** Units behind a number, one and many. */
  units: { meter: ['metro', 'metros'], second: ['segundo', 'segundos'], gram: ['gramo', 'gramos'], kelvin: ['kelvin', 'kelvins'], ampere: ['amperio', 'amperios'], volt: ['voltio', 'voltios'], watt: ['vatio', 'vatios'], joule: ['julio', 'julios'], newton: ['newton', 'newtons'], tesla: ['tesla', 'teslas'], coulomb: ['culombio', 'culombios'], farad: ['faradio', 'faradios'], henry: ['henrio', 'henrios'], liter: ['litro', 'litros'], hertz: ['hercio', 'hercios'], pascal: ['pascal', 'pascales'], electronvolt: ['electronvoltio', 'electronvoltios'], mole: ['mol', 'moles'], parsec: ['pársec', 'pársecs'], year: ['año', 'años'], radian: ['radián', 'radianes'], steradian: ['estereorradián', 'estereorradianes'], jansky: ['jansky', 'janskys'], erg: ['ergio', 'ergios'], hour: ['hora', 'horas'], minute: ['minuto', 'minutos'], arcsecond: ['segundo de arco', 'segundos de arco'], arcminute: ['minuto de arco', 'minutos de arco'], ohm: ['ohmio', 'ohmios'], barn: ['barn', 'barns'] },
  prefixed: (prefix, unit) => { const own = { milli: 'mili' }[prefix] || prefix; return (/^metros?$/.test(unit) ? own.replace(/([aio])$/, (c) => ({ a: 'á', i: 'í', o: 'ó' })[c]) : own) + unit; },
  per: (unit) => `por ${unit}`,
  words: `
equals|igual a
is equal to|igual a
plus|más
minus|menos
plus or minus|más menos
minus or plus|menos más
times|por
cross|cruz
dot|punto
star|estrella
divided by|dividido por
over|sobre
slash|barra oblicua
backslash|barra inversa
double slash|doble barra oblicua
double backslash|doble barra inversa
is less than|menor que
is greater than|mayor que
less than|menor que
greater than|mayor que
is less than or equal to|menor o igual que
is greater than or equal to|mayor o igual que
less than or equal to|menor o igual que
greater than or equal to|mayor o igual que
is not equal to|distinto de
is not less than|no menor que
is not greater than|no mayor que
is approximately|aproximadamente
is about|aproximadamente
approximately|aproximadamente
is approximately equal to|aproximadamente igual a
is approximately or equal to|aproximadamente o exactamente igual a
is identical to|idéntico a
is equivalent to|equivalente a
is equivalent or isomorphic to|equivalente o isomorfo a
is conjugate to|conjugado de
is similar to|semejante a
is similar or equal to|semejante o igual a
is congruent to|congruente con
is isomorphic to|isomorfo a
is prime|es primo
annuity symbol|símbolo de anualidad
candrabindu|Candrabindu
corner|esquina
turned comma|coma invertida
bridge|puente
hook|gancho
curved arrow|flecha curva
double vertical bar double left turnstile|doble barra vertical doble torniquete izquierdo
integral with square|integral con cuadrado
open angle bracket with bar|abre paréntesis angular con barra
close angle bracket with bar|cierra paréntesis angular con barra
circle with horizontal bar|círculo con barra horizontal
integral with double stroke|integral con doble trazo
big double wedge|cuña doble grande
big double vee|cuña doble invertida grande
clockwise contour integral|integral de contorno en sentido horario
anticlockwise contour integral|integral de contorno en sentido antihorario
fat semicolon|punto y coma grueso
barred left tack|tachuela izquierda con barra
left multimap|multiaplicación hacia la izquierda
left double arrow|flecha doble hacia la izquierda
cent sign|signo de centavo
dotless i|i sin punto
dotless j|j sin punto
stroke|trazo
turned Y|Y invertida
precedes or is similar to|precede o es semejante a
succeeds or is similar to|sucede o es semejante a
union with dot|unión con punto
and is prime|y es primo
is left adjoint to|adjunto a la izquierda de
derives and is|demuestra y es
derived from|demostrado por
is proportional to|proporcional a
is asymptotically equal to|asintóticamente igual a
is asymptotically equivalent to|asintóticamente equivalente a
is distributed as|distribuido como
is indifferent to|indiferente a
is distributed as, or similar to,|distribuido como, o semejante a,
scales as|escala como
is up to constants at most|es, salvo constantes, a lo sumo
is up to constants at least|es, salvo constantes, al menos
is up to constants equal to|es, salvo constantes, igual a
is much less than|mucho menor que
is much greater than|mucho mayor que
much less than|mucho menor que
much greater than|mucho mayor que
is very much less than|muchísimo menor que
is very much greater than|muchísimo mayor que
is absolutely continuous with respect to|absolutamente continuo respecto de
is way below|está muy por debajo de
is less than or about|menor o aproximadamente igual a
is greater than or about|mayor o aproximadamente igual a
is less than or greater than|menor o mayor que
is greater than or less than|mayor o menor que
is less than equal to or greater than|menor, igual o mayor que
is greater than equal to or less than|mayor, igual o menor que
less than above double line equal above greater than|menor encima de igual encima de mayor
greater than above double line equal above less than|mayor encima de igual encima de menor
is less than with dot|menor que, con punto
is greater than with dot|mayor que, con punto
is less than, not equal to|menor y no igual a
is greater than, not equal to|mayor y no igual a
is less than but not equal to|menor pero no igual a
is greater than but not equal to|mayor pero no igual a
is less than but not equivalent to|menor pero no equivalente a
is greater than but not equivalent to|mayor pero no equivalente a
is less than and not approximate|menor y no aproximado a
is greater than and not approximate|mayor y no aproximado a
slanted equal to or less than|igual inclinado o menor que
slanted equal to or greater than|igual inclinado o mayor que
is less than or equal to, with a dot,|menor o igual que, con un punto,
is greater than or equal to, with a dot,|mayor o igual que, con un punto,
curly greater than|mayor curvo
curly less than|menor curvo
curly greater than or equal to|mayor curvo o igual
curly less than or equal to|menor curvo o igual
is preferred to|es preferido a
is less preferred than|es menos preferido que
is at least as preferred as|es al menos tan preferido como
is at most as preferred as|es a lo sumo tan preferido como
is better than|mejor que
is worse than|peor que
is at least as good as|es al menos tan bueno como
is at most as good as|es a lo sumo tan bueno como
dominates|domina a
is dominated by|es dominado por
strictly dominates|domina estrictamente a
is strictly dominated by|es dominado estrictamente por
majorizes|mayoriza a
is majorized by|es mayorizado por
is finer than|más fino que
is coarser than|más grueso que
is finer than or equal to|más fino o igual que
is coarser than or equal to|más grueso o igual que
precedes, with a dot,|precede a, con un punto,
succeeds, with a dot,|sucede a, con un punto,
is covered by|está cubierto por
covers|cubre a
is strictly majorized by|está estrictamente mayorizado por
strictly majorizes|mayoriza estrictamente a
precedes|precede a
succeeds|sucede a
precedes or equals|precede o es igual a
succeeds or equals|sucede o es igual a
does not precede|no precede a
does not succeed|no sucede a
precedes or is about|precede o es aproximadamente
succeeds or is about|sucede o es aproximadamente
precedes but is not equal to|precede pero no es igual a
succeeds but is not equal to|sucede pero no es igual a
precedes, not equal to,|precede, no igual a,
succeeds, not equal to,|sucede, no igual a,
precedes but is not equivalent to|precede pero no es equivalente a
succeeds but is not equivalent to|sucede pero no es equivalente a
precedes above not almost equal to|precede encima de no aproximadamente igual a
succeeds above not almost equal to|sucede encima de no aproximadamente igual a
equals or precedes|igual a o precede a
equals or succeeds|igual a o sucede a
is an elementary submodel of|es un submodelo elemental de
is of the same order as|del mismo orden que
is defined as|definido como
defines|define
corresponds to|corresponde a
is geometrically equal to|geométricamente igual a
is approximately equal to or the image of|aproximadamente igual a o la imagen de
is the image of or approximately equal to|es la imagen de o aproximadamente igual a
equals, with a dot above,|igual a, con un punto encima,
equals, with a dot below,|igual a, con un punto debajo,
equals, with a ring above,|igual a, con un anillo encima,
equals, with a ring in it,|igual a, con un anillo dentro,
equals, with a v above,|igual a, con una v encima,
equals, with an arc above,|igual a, con un arco encima,
equals, with a star above,|igual a, con una estrella encima,
equals, with a tilde above,|igual a, con una tilde encima,
equals, with a bump,|igual a, con una joroba,
equals, with two bumps,|igual a, con dos jorobas,
equals sign with tilde|signo igual con tilde
similar-or-equal sign|signo semejante o igual
is congruent, not equal to,|congruente, no igual a,
reversed tilde|tilde invertida
reversed tilde equals|tilde invertida igual
reversed similar to|semejante invertido a
reversed similar or equal to|semejante invertido o igual a
minus over tilde|menos encima de tilde
triple tilde|triple tilde
is transverse to|transversal a
is not perpendicular to|no perpendicular a
is perpendicular to|perpendicular a
perpendicular to|perpendicular a
perpendicular|perpendicular
perpendicular sign|signo perpendicular
perp|ortogonal
is singular to|singular respecto de
is parallel to|paralelo a
is not parallel to|no paralelo a
parallel to|paralelo a
parallel|paralelo
equal and parallel to|igual y paralelo a
exactly divides|divide exactamente a
divides|divide a
does not divide|no divide a
is independent of|independiente de
is not independent of|no independiente de
converges weakly to|converge débilmente a
converges in distribution to|converge en distribución a
is a subgroup of|es un subgrupo de
is a normal subgroup of|es un subgrupo normal de
is a partition of|es una partición de
satisfies|satisface
supports|sustenta
does not satisfy|no satisface
does not support|no sustenta
forces|fuerza
does not force|no fuerza
proves|demuestra
does not prove|no demuestra
models|satisface
does not model|no satisface
asserts|afirma
between|entre
in|en
not in|no en
contains|contiene
does not contain|no contiene
is a subset of|subconjunto de
is a subset of or equal to|subconjunto de o igual a
is a superset of|superconjunto de
is a superset of or equal to|superconjunto de o igual a
is a proper subset of|subconjunto propio de
is a proper superset of|superconjunto propio de
is not a subset of|no subconjunto de
is not a subset of or equal to|no subconjunto de ni igual a
is not a superset of|no superconjunto de
is not a superset of or equal to|no superconjunto de ni igual a
double subset|doble subconjunto
double superset|doble superconjunto
square subset|subconjunto cuadrado
square superset|superconjunto cuadrado
square subset or equal|subconjunto cuadrado o igual
square superset or equal|superconjunto cuadrado o igual
square subset, not equal|subconjunto cuadrado, no igual
square superset, not equal|superconjunto cuadrado, no igual
union|unión
intersection|intersección
the union of|la unión de
the intersection of|la intersección de
double intersection|doble intersección
double union|doble unión
intersection with dot|intersección con punto
disjoint union|unión disjunta
square union|unión cuadrada
square intersection|intersección cuadrada
double square union|doble unión cuadrada
double square intersection|doble intersección cuadrada
set minus|menos el conjunto
the empty set|el conjunto vacío
and|y lógico
or|o lógico
not|no
double wedge|cuña doble
double vee|cuña doble invertida
double barred wedge|cuña con doble barra
wedge with a dot|cuña con punto
vee with a dot|cuña invertida con punto
curly wedge|cuña curva
curly vee|cuña curva invertida
nand|no y
wedge|cuña
vee|cuña invertida
exclusive or|o exclusivo
reversed not|no invertido
for all|para todo
there exists|existe
there exists a unique|existe un único
there is no|no existe
therefore|por lo tanto
because|porque
where|donde
such that|tal que
given|dado
bottom|bottom
top|top
implies|implica
does not imply|no implica
is implied by|está implicado por
if and only if|si y solo si
not if and only if|no equivale a
strictly implies|implica estrictamente
is strictly implied by|está implicado estrictamente por
linear implication|implicación lineal
complement|complemento
to|hacia
does not converge weakly to|no converge débilmente a
does not go to|no va a
the number of|el número de
is of the order of|es del orden de
goes to, as|va a, cuando
goes to|va a
from above|por valores superiores
from below|por valores inferiores
leads to|lleva a
maps to|se aplica en
maps from|es imagen de
maps onto|se aplica sobreyectivamente en
embeds into|se incluye en
does not embed into|no se incluye en
restricted to|restringido a
in equilibrium with|en equilibrio con
yields|da
does not yield|no da
arrow|flecha
right arrow|flecha hacia la derecha
left arrow|flecha hacia la izquierda
up arrow|flecha hacia arriba
down arrow|flecha hacia abajo
left right arrow|flecha hacia la izquierda y la derecha
up down arrow|flecha hacia arriba y abajo
up right arrow|flecha hacia arriba a la derecha
up left arrow|flecha hacia arriba a la izquierda
down right arrow|flecha hacia abajo a la derecha
down left arrow|flecha hacia abajo a la izquierda
double arrow|flecha doble hacia la derecha
right double arrow|flecha doble hacia la derecha
double left arrow|flecha doble hacia la izquierda
double up arrow|flecha doble hacia arriba
double down arrow|flecha doble hacia abajo
double up down arrow|flecha doble hacia arriba y abajo
double up right arrow|flecha doble hacia arriba a la derecha
double down right arrow|flecha doble hacia abajo a la derecha
double up left arrow|flecha doble hacia arriba a la izquierda
double down left arrow|flecha doble hacia abajo a la izquierda
triple right arrow|flecha triple hacia la derecha
triple left arrow|flecha triple hacia la izquierda
triple up arrow|flecha triple hacia arriba
triple down arrow|flecha triple hacia abajo
right arrow with stroke|flecha tachada hacia la derecha
left arrow with stroke|flecha tachada hacia la izquierda
left right arrow with stroke|flecha tachada hacia la izquierda y la derecha
dashed arrow|flecha discontinua
dashed right arrow|flecha discontinua hacia la derecha
dashed left arrow|flecha discontinua hacia la izquierda
dashed up arrow|flecha discontinua hacia arriba
dashed down arrow|flecha discontinua hacia abajo
hooked arrow|flecha con gancho
two-headed arrow|flecha de dos puntas
two-headed left arrow|flecha de dos puntas hacia la izquierda
two-headed up arrow|flecha de dos puntas hacia arriba
two-headed down arrow|flecha de dos puntas hacia abajo
maps-to arrow|flecha de aplicación
equilibrium arrow|flecha de equilibrio
right arrow with tail|flecha con cola hacia la derecha
left arrow with tail|flecha con cola hacia la izquierda
left arrow with hook|flecha con gancho hacia la izquierda
right arrow with hook|flecha con gancho hacia la derecha
left arrow with loop|flecha con lazo hacia la izquierda
right arrow with loop|flecha con lazo hacia la derecha
up right arrow with hook|flecha con gancho hacia arriba a la derecha
up left arrow with hook|flecha con gancho hacia arriba a la izquierda
down right arrow with hook|flecha con gancho hacia abajo a la derecha
down left arrow with hook|flecha con gancho hacia abajo a la izquierda
left right wave arrow|flecha ondulada hacia la izquierda y la derecha
wavy left arrow|flecha ondulada hacia la izquierda
wavy right arrow|flecha ondulada hacia la derecha
long wavy right arrow|flecha ondulada larga hacia la derecha
arrow turning left|flecha que gira a la izquierda
arrow turning right|flecha que gira a la derecha
down arrow turning left|flecha hacia abajo que gira a la izquierda
down arrow turning right|flecha hacia abajo que gira a la derecha
up arrow with tip left|flecha hacia arriba con punta a la izquierda
up arrow with tip right|flecha hacia arriba con punta a la derecha
up arrow from a bar|flecha hacia arriba desde una barra
down arrow from a bar|flecha hacia abajo desde una barra
open right arrow|flecha abierta hacia la derecha
open left arrow|flecha abierta hacia la izquierda
open left right arrow|flecha abierta hacia la izquierda y la derecha
arrow up right and down left|flecha hacia arriba a la derecha y abajo a la izquierda
arrow up left and down right|flecha hacia arriba a la izquierda y abajo a la derecha
clockwise circle arrow|flecha circular en sentido horario
anticlockwise circle arrow|flecha circular en sentido antihorario
two right arrows|dos flechas hacia la derecha
two left arrows|dos flechas hacia la izquierda
two up arrows|dos flechas hacia arriba
two down arrows|dos flechas hacia abajo
left and right arrows|flechas hacia la izquierda y hacia la derecha
right and left arrows|flechas hacia la derecha y hacia la izquierda
up and down arrows|flechas hacia arriba y hacia abajo
down and up arrows|flechas hacia abajo y hacia arriba
right harpoon|arpón hacia la derecha
left harpoon|arpón hacia la izquierda
right harpoon down|arpón inferior hacia la derecha
left harpoon down|arpón inferior hacia la izquierda
up harpoon|arpón hacia arriba
down harpoon|arpón hacia abajo
down harpoon left|arpón izquierdo hacia abajo
right and left harpoons|arpones hacia la derecha y la izquierda
left and right harpoons|arpones hacia la izquierda y la derecha
up and down harpoon|arpón hacia arriba y abajo
up and down harpoons|arpones hacia arriba y abajo
down and up harpoons|arpones hacia abajo y arriba
left up right down harpoon|arpón izquierda arriba, derecha abajo
left down right up harpoon|arpón izquierda abajo, derecha arriba
two left harpoons|dos arpones hacia la izquierda
two right harpoons|dos arpones hacia la derecha
two up harpoons|dos arpones hacia arriba
two down harpoons|dos arpones hacia abajo
lightning bolt|rayo
infinity|infinito
partial|parcial
nabla|nabla
nabla squared|nabla al cuadrado
sum|suma
product|producto
coproduct|coproducto
integral|integral
contour integral|integral de contorno
double integral|integral doble
triple integral|integral triple
quadruple integral|integral cuádruple
multiple integral|integral múltiple
surface integral|integral de superficie
volume integral|integral de volumen
mean integral|integral media
slashed integral|integral con barra
circulation integral|integral de circulación
clockwise integral|integral en sentido horario
anticlockwise integral|integral en sentido antihorario
upper integral|integral superior
lower integral|integral inferior
sum integral|suma integral
sum modulo two|suma módulo dos
integral with intersection|integral con intersección
integral with union|integral con unión
integral with a times sign|integral con signo por
tensor product|producto tensorial
direct sum|suma directa
tensor|tensor
composed with|compuesto con
concatenated with|concatenado con
circle|círculo
equals in distribution|igual en distribución a
pushforward|medida imagen
caret|acento circunflejo
circle sign|signo de círculo
elementwise times|por, elemento a elemento,
circled dot|punto en círculo
circled plus|más en círculo
circled minus|menos en círculo
circled times|por en círculo
circled slash|barra oblicua en círculo
circled backslash|barra inversa en círculo
circled star|estrella en círculo
circled ring|anillo en círculo
circled dash|guion en círculo
circled bar|barra en círculo
circled equals|igual en círculo
circled division|división en círculo
circled less than|menor en círculo
circled greater than|mayor en círculo
circled|en círculo
boxed plus|más en recuadro
boxed minus|menos en recuadro
boxed times|por en recuadro
boxed dot|punto en recuadro
boxed star|estrella en recuadro
boxed slash|barra oblicua en recuadro
boxed backslash|barra inversa en recuadro
boxed circle|círculo en recuadro
boxed square|cuadrado en recuadro
box divided in two|recuadro dividido en dos
left semidirect product|producto semidirecto izquierdo
right semidirect product|producto semidirecto derecho
wreath product|producto corona
shuffle product|producto de barajado
interior product|producto interior
right interior product|producto interior derecho
Hermitian conjugate|conjugado hermítico
original of|original de
image of|imagen de
multimap|multiaplicación
double multimap|doble multiaplicación
monus|monus
dot plus|más con punto
minus with a dot below|menos con punto debajo
times with a dot|por con punto
division times|por de división
join|junta
meet|ínfimo
relative to|respecto a
convolved with|convolucionado con
interleaved with|intercalado con
interleaving|intercalación
par|par
proportion|proporción
dash colon|guion dos puntos
restricted|restringido
dual|dual
transpose|transpuesta
dagger|daga
double dagger|doble daga
prime|prima
double prime|doble prima
triple prime|triple prima
back prime|prima invertida
reversed prime|prima invertida
upper shriek|exclamación superior
lower shriek|exclamación inferior
hash|almohadilla
asterisk|asterisco
bullet|viñeta
root|raíz
bar|barra
hat|circunflejo
check|carón
breve|breve
vector|vector
tilde|tilde
tilde sign|signo de tilde
acute|acento agudo
grave|acento grave
double dot|dos puntos encima
triple dot|tres puntos encima
four dots|cuatro puntos encima
ring|anillo
arc|arco
indent|sangría
italic|cursiva
underlined|subrayado
underscore|guion bajo
with stroke|tachado
factorial|factorial
double factorial|doble factorial
exclamation mark|signo de exclamación
question mark|signo de interrogación
percent|por ciento
per mille|por mil
degrees|grados
degrees Celsius|grados Celsius
degrees Fahrenheit|grados Fahrenheit
angle|ángulo
measured angle|ángulo medido
spherical angle|ángulo esférico
right angle|ángulo recto
diameter|diámetro
diameter or average|diámetro o media
ell|l
h bar|h barrada
Weierstrass p|p de Weierstrass
turned G|G girada
turned F|F girada
eth|eth
digamma|digamma
aleph|alef
beth|bet
gimel|guímel
daleth|dálet
lambda bar|lambda barra
mho|mho
the sum|la suma
the integers|los enteros
imaginary unit|unidad imaginaria
imaginary i|i imaginaria
the real part of|la parte real de
the imaginary part of|la parte imaginaria de
the signum of|el signo de
the Legendre symbol of|el símbolo de Legendre de
the Jacobi symbol of|el símbolo de Jacobi de
the Kronecker symbol of|el símbolo de Kronecker de
end symbol|fin símbolo
the transpose of|la transpuesta de
to the power|elevado a
end power|fin potencia
end power,|fin potencia,
to the|a la
squared|al cuadrado
cubed|al cubo
superscript|superíndice
end superscript|fin superíndice
left superscript|superíndice izquierdo
left sub|subíndice izquierdo
sub|subíndice
mark|marca
envelope|sobre
open star|estrella abierta
end sub|fin subíndice
quantity|cantidad
end quantity|fin cantidad
choose|binomial
multichoose|binomial con repetición
the fraction|fracción
end fraction|fin fracción
with nothing|sin nada
the rule|la regla
end rule|fin regla
without premise|sin premisa
gives|da
the square root of|raíz cuadrada de
the cube root of|raíz cúbica de
end root|fin raíz
boxed|en recuadro
end boxed|fin recuadro
crossed out|tachado
end crossed out|fin tachado
becomes|pasa a ser
the part|la parte
end part|fin parte
labelled|con la etiqueta
above|encima
below|debajo
with|con
with dot above|con punto encima
with arrow above|con flecha encima
with left arrow above|con una flecha hacia la izquierda encima
with right arrow above|con una flecha hacia la derecha encima
with left right arrow above|con flecha hacia la izquierda y la derecha encima
with diaeresis|con diéresis
with acute accent|con acento agudo
with grave accent|con acento grave
with circumflex|con acento circunflejo
with cedilla|con cedilla
evaluated at|evaluado en
evaluated from|evaluado desde
at|en
of|de
from|desde
for|para
end range|fin rango
if|si
otherwise|en otro caso
direct limit|límite directo
inverse limit|límite inverso
limit|límite
limit superior|límite superior
limit inferior|límite inferior
a table of|tabla de
a matrix of|matriz de
with a line after column|con una línea tras la columna
with a line after row|con una línea tras la fila
and after row|y tras la fila
and column|y la columna
and row|y la fila
with a line between all columns|con una línea entre todas las columnas
with a line between all rows|con una línea entre todas las filas
and between all rows|y entre todas las filas
between all columns|entre todas las columnas
between all rows|entre todas las filas
rows|filas
row|fila
columns|columnas
column|columna
end table|fin tabla
end matrix|fin matriz
blank|vacío
a value in|un valor en
cases|casos
case|caso
end cases|fin casos
per minute|por minuto
end brace|fin llave
a diagram of boxes|diagrama de casillas
a diagram of|diagrama de
end diagram|fin diagrama
one row|una fila
after|tras
free|libres
bra|bra
end bra|fin bra
ket|ket
end ket|fin ket
norm|norma
equation|ecuación
equations|ecuaciones
comment:|comentario:
next|siguiente
open paren|abre paréntesis
close paren|cierra paréntesis
paren|paréntesis
double paren|abre doble paréntesis
close double paren|cierra doble paréntesis
open double paren|abre doble paréntesis
open bracket|abre corchete
close bracket|cierra corchete
open double bracket|abre doble corchete
close double bracket|cierra doble corchete
open brace|abre llave
close brace|cierra llave
open double brace|abre doble llave
close double brace|cierra doble llave
open angle bracket|abre paréntesis angular
close angle bracket|cierra paréntesis angular
open double angle bracket|abre doble paréntesis angular
close double angle bracket|cierra doble paréntesis angular
open floor|abre parte entera
close floor|cierra parte entera
open ceiling|abre techo
close ceiling|cierra techo
open bag|abre bolsa
close bag|cierra bolsa
open moustache|abre bigote
close moustache|cierra bigote
open tortoise shell bracket|abre corchete de tortuga
close tortoise shell bracket|cierra corchete de tortuga
upper left corner|esquina superior izquierda
upper right corner|esquina superior derecha
lower left corner|esquina inferior izquierda
lower right corner|esquina inferior derecha
open quote|abre comillas
close quote|cierra comillas
vertical bar|barra vertical
double vertical bar|doble barra vertical
triple vertical bar|triple barra vertical
white bar|barra blanca
right turnstile|torniquete derecho
left tack|tachuela izquierda
turnstile with two vertical bars|torniquete con dos barras verticales
Lie derivative|derivada de Lie
pound sign|signo de libra
double down tack|doble tachuela hacia abajo
left double tack|doble tachuela izquierda
double vertical bar double right turnstile|doble barra vertical con doble torniquete derecho
triple vertical bar right turnstile|triple barra vertical con torniquete derecho
negated double vertical bar double right turnstile|doble barra vertical con doble torniquete derecho negado
intercal|intercal
dot dot dot|puntos suspensivos
dot dot|punto punto
vertical dots|puntos verticales
diagonal dots|puntos en diagonal
rising diagonal dots|puntos en diagonal ascendente
comma|coma
semicolon|punto y coma
colon|dos puntos
period|punto
point|coma
dash|guion
section sign|signo de sección
paragraph sign|signo de párrafo
visible space|espacio visible
at sign|arroba
ampersand|et
copyright|copyright
close up|juntar
unknown symbol|símbolo desconocido
apostrophe|apóstrofo
pounds|libras
dollar|dólar
dollars|dólares
euro|euro
yen|yen
triangle|triángulo
small|pequeña
small triangle|triángulo pequeño
left triangle|triángulo hacia la izquierda
right triangle|triángulo hacia la derecha
down triangle|triángulo hacia abajo
left triangle or equal|triángulo hacia la izquierda o igual
right triangle or equal|triángulo hacia la derecha o igual
black triangle|triángulo negro
black right triangle|triángulo negro hacia la derecha
black left triangle|triángulo negro hacia la izquierda
black down triangle|triángulo negro hacia abajo
square|cuadrado
black square|cuadrado negro
black circle|círculo negro
diamond|rombo
black diamond|rombo negro
diamond with a dot|rombo con punto
lozenge|losange
black lozenge|losange negro
rectangle|rectángulo
ellipse|elipse
black ellipse|elipse negra
check mark|marca de verificación
smile|sonrisa
frown|ceño
sharp|sostenido
flat|bemol
natural|becuadro
Maltese cross|cruz de Malta
dangerous bend|curva peligrosa
clubs|tréboles
hearts|corazones
spades|picas
black hearts|corazones negros
white clubs|tréboles blancos
white spades|picas blancas
star of David|estrella de David
moon|luna
sun|Sol
Mercury|Mercurio
Venus|Venus
Earth|Tierra
Mars|Marte
Jupiter|Júpiter
Saturn|Saturno
Uranus|Urano
Neptune|Neptuno
Pluto|Plutón
alternating current|corriente alterna
single bond|enlace simple
double bond|enlace doble
triple bond|enlace triple
dotted bond|enlace de puntos
end of proof|fin de la demostración
tangential|tangencial
sine|seno
cosine|coseno
tangent|tangente
cotangent|cotangente
natural log|logaritmo natural
determinant|determinante
exponential|exponencial
exponential of|exponencial de
meters|metros
seconds|segundos
grams|gramos
kelvins|kelvins
watts|vatios
amperes|amperios
volts|voltios
liters|litros
joules|julios
newtons|newtons
teslas|teslas
farads|faradios
henries|henrios
hertz|hercios
coulombs|culombios
pascals|pascales
radians|radianes
arcseconds|segundos de arco
arcminutes|minutos de arco
moles|moles
molar|molar
gauss|gauss
janskys|janskys
electronvolts|electronvoltios
ohms|ohmios
kilohms|kiloohmios
megohms|megaohmios
barns|barns
hours|horas
minutes|minutos
gigaohms|gigaohmios
teraohms|teraohmios
milliohms|miliohmios
nanoohms|nanoohmios
picoohms|picoohmios
microohms|microohmios
asymptotic sign|signo asintótico
equivalence sign|signo de equivalencia
isomorphism sign|signo de isomorfismo
coproduct sign|signo de coproducto
parallel sign|signo paralelo
star sign|signo de estrella
bowtie|pajarita
box|caja
hyphen|guion
multiset union|unión de multiconjuntos
two-headed right arrow|flecha de dos puntas hacia la derecha
is right arrow with hook|flecha con gancho hacia la derecha
is less than or similar to|menor o semejante a
is greater than or similar to|mayor o semejante a
is linearly equivalent to|linealmente equivalente a
is majorised by|es mayorizado por
does not dominate|no domina a
does not prove or equal|no demuestra ni es igual a
does not precede or equal|no precede ni es igual a
does not succeed or equal|no sucede ni es igual a
does not scale as|no escala como
does not majorize|no mayoriza a
does not strictly dominate|no domina estrictamente a
rewrites to|se reescribe como
turned subset of or equal to|subconjunto girado o igual
slanted equals|igual inclinado
is exact|exacto
exact|exacto
big wedge|cuña grande
big vee|cuña invertida grande
inverse|inversa
inverse transpose|transpuesta inversa
five-pointed star|estrella de cinco puntas
superscript triangle down|triángulo hacia abajo en superíndice
hyperbolic sine|seno hiperbólico
hyperbolic cosine|coseno hiperbólico
hyperbolic tangent|tangente hiperbólica
the absolute value of|valor absoluto de
end absolute value|fin valor absoluto
end norm|fin norma
end drawing|fin dibujo
with repeating digit|con cifra periódica
with repeating digits|con cifras periódicas
the word sub|la palabra sub
the word end|la palabra end
the word over|la palabra over
essential supremum|supremo esencial
essential infimum|ínfimo esencial
about|aproximadamente
slanted|inclinado
equals with|igual, con
probability|probabilidad
trace|traza
inner|interior
an arrow|una flecha
another arrow|otra flecha
the arrow labelled|la flecha con la etiqueta
the arrow from|la flecha de
the first arrow from|la primera flecha de
the second arrow from|la segunda flecha de
the third arrow from|la tercera flecha de
a point between|un punto entre
arrow from|flecha de
dashed arrow from|flecha discontinua de
double arrow from|flecha doble de
triple arrow from|flecha triple de
hooked arrow from|flecha con gancho de
arrow with a double head|flecha con punta doble
arrow with a double head from|flecha con punta doble de
tailed arrow from|flecha con cola de
two-way arrow from|flecha en ambos sentidos de
wavy arrow from|flecha ondulada de
maps-to arrow from|flecha de aplicación de
line from|línea de
dashed line from|línea discontinua de
double line from|línea doble de
wavy line from|línea ondulada de
equal sign from|signo igual de
corner sign|signo de esquina
itself|sí misma
each cell of row|cada celda de la fila
each cell of column|cada celda de la columna
to the next|a la siguiente
to the one before|a la anterior
to the one below|a la de abajo
to the one above|a la de arriba
one-to-one|uno a uno
empty|vacío
Figure|Figura
Table|Tabla
no description by the author yet|aún sin descripción
its name in the source, no description by the author yet|su nombre en la fuente, aún sin descripción
see the description of|véase la descripción de
the figure before it|la figura anterior
part|parte
drawing with arrows|dibujo con flechas
drawing with the labels|dibujo con las etiquetas
drawing with the label|dibujo con la etiqueta
with arrows|con flechas
with the labels|con las etiquetas
with the label|con la etiqueta
drawing with title:|dibujo con título:
drawing with|dibujo con
drawing without a description|dibujo sin descripción
picture with the labels|imagen con las etiquetas
picture with the label|imagen con la etiqueta
picture with the words|imagen con las palabras
picture with the word|imagen con la palabra
picture with|imagen con
the labels|las etiquetas
the label|la etiqueta
the words|las palabras
the word|la palabra
different labels|etiquetas distintas
many different labels|muchas etiquetas distintas
title:|título:
legend:|leyenda:
legend for all panels|leyenda de todos los paneles
x axis:|eje x:
y axis:|eje y:
y axis on the right:|eje y a la derecha:
z axis:|eje z:
x axis|eje x
y axis|eje y
z axis|eje z
numbers|números
number|número
dotted arrow|flecha de puntos
dotted arrow from|flecha de puntos de
dotted line from|línea de puntos de
thick arrow from|flecha gruesa de
thick line from|línea gruesa de
thick dashed arrow from|flecha gruesa discontinua de
thick dashed line from|línea gruesa discontinua de
thick dotted arrow from|flecha gruesa de puntos de
thick dotted line from|línea gruesa de puntos de
thick two-way arrow from|flecha gruesa en ambos sentidos de
colour bar:|escala de colores:
colour bar|escala de colores
names|nombres
name|nombre
drawing with tree:|dibujo con árbol:
picture with tree:|imagen con árbol:
drawing with a tree of|dibujo con un árbol de
tree:|árbol:
a tree of|un árbol de
nodes in|nodos en
levels|niveles
under|debajo de
edge|arista
a node without words|un nodo sin palabras
the label beginning|la etiqueta que empieza por
the first|el primer
the second|el segundo
the third|el tercer
the fourth|el cuarto
the fifth|el quinto
the sixth|el sexto
the seventh|el séptimo
the eighth|el octavo
the ninth|el noveno
the tenth|el décimo
is at most a constant times|a lo sumo una constante por
is at least a constant times|al menos una constante por
is at most a constant depending on|a lo sumo una constante que depende de
is at least a constant depending on|al menos una constante que depende de
a picture|una imagen
the real part|parte real
the imaginary part|parte imaginaria
plus sign|signo más
minus sign|signo menos
drawing:|dibujo:
turnstile|torniquete
presuperscript|superíndice izquierdo
presubscript|subíndice izquierdo
modulo|módulo
equivalence|equivalencia
equals sign|signo igual
cup|signo de unión
cap|signo de intersección
subset sign|signo de subconjunto
superset sign|signo de superconjunto
subset or equal sign|signo de subconjunto o igual
superset or equal sign|signo de superconjunto o igual
boxed text|texto enmarcado
much-less-than sign|signo mucho menor
much-greater-than sign|signo mucho mayor
back to|volver a
red|rojo
all red|todo en rojo
green|verde
all green|todo en verde
blue|azul
all blue|todo en azul
orange|naranja
all orange|todo en naranja
brown|marrón
all brown|todo en marrón
purple|morado
all purple|todo en morado
pink|rosa
all pink|todo en rosa
turquoise|turquesa
all turquoise|todo en turquesa
violet|violeta
all violet|todo en violeta
lavender|lavanda
all lavender|todo en lavanda
lilac|lila
all lilac|todo en lila
magenta|magenta
all magenta|todo en magenta
teal|verde azulado
all teal|todo en verde azulado
cyan|cian
all cyan|todo en cian
grey|gris
all grey|todo en gris
shaded|sombreado
all italic|todo en cursiva
all shaded|todo sombreado
olive|verde oliva
all olive|todo en verde oliva
yellow|amarillo
all yellow|todo en amarillo
light red|rojo claro
all light red|todo en rojo claro
light green|verde claro
all light green|todo en verde claro
light blue|azul claro
all light blue|todo en azul claro
light orange|naranja claro
all light orange|todo en naranja claro
light brown|marrón claro
all light brown|todo en marrón claro
light purple|morado claro
all light purple|todo en morado claro
light pink|rosa claro
all light pink|todo en rosa claro
light turquoise|turquesa claro
all light turquoise|todo en turquesa claro
light yellow|amarillo claro
all light yellow|todo en amarillo claro
dark red|rojo oscuro
all dark red|todo en rojo oscuro
dark green|verde oscuro
all dark green|todo en verde oscuro
dark blue|azul oscuro
all dark blue|todo en azul oscuro
dark orange|naranja oscuro
all dark orange|todo en naranja oscuro
dark brown|marrón oscuro
all dark brown|todo en marrón oscuro
dark purple|morado oscuro
all dark purple|todo en morado oscuro
dark pink|rosa oscuro
all dark pink|todo en rosa oscuro
dark turquoise|turquesa oscuro
all dark turquoise|todo en turquesa oscuro
dark yellow|amarillo oscuro
all dark yellow|todo en amarillo oscuro
all bold|todo en negrita
all numbers bold|todos los números en negrita
all numbers italic|todos los números en cursiva
struck out|tachado
end struck out|fin de lo tachado
the same author or authors|mismo autor o mismos autores
reference|referencia
references|referencias
badge:|distintivo:
ORCID|ORCID
Creative Commons|Creative Commons
labels|etiquetas
labels:|etiquetas:
labels in|etiquetas en
labels on the left:|etiquetas a la izquierda:
labels above:|etiquetas arriba:
labels above all:|etiquetas encima de todo:
above all:|encima de todo:
below all:|debajo de todo:
between them:|entre ellos:
on the left:|a la izquierda:
in the middle:|en el centro:
on the right:|a la derecha:
at the top left:|arriba a la izquierda:
at the top right:|arriba a la derecha:
at the bottom left:|abajo a la izquierda:
at the bottom right:|abajo a la derecha:
above:|arriba:
below:|abajo:
numbers in|números en
other number|otro número
other numbers|otros números
the number|el número
the other number|el otro número
from left to right|de izquierda a derecha
from top to bottom|de arriba abajo
from bottom to top|de abajo arriba
value|valor
values|valores
line|línea
lines|líneas
other line|otra línea
other lines|otras líneas
other parts|otras partes
other lines are not told|hay otras líneas que no se describen
the lines and arrows are not told|las líneas y flechas no se describen
other lines and arrows are not told|hay otras líneas y flechas que no se describen
other signs are not told|hay otros signos que no se describen
other parts are not told|hay otras partes que no se describen
name not told|nombre no descrito
the legend is not told|la leyenda no se describe
there may be more words|puede haber más palabras
up to|hasta
loops from a label to itself|bucles de una etiqueta a sí misma
loop from a label to itself|bucle de una etiqueta a sí misma
the numbers are not told|los números no se describen
other numbers are not told|hay otros números que no se describen
other words are not told|hay otras palabras que no se describen
the labels are not told|las etiquetas no se indican
not told:|sin describir:
other labels|otras etiquetas
other labels:|otras etiquetas:
another label:|otra etiqueta:
lines and arrows|líneas y flechas
other lines and arrows|otras líneas y flechas
arrows and other lines|flechas y otras líneas
other arrows and other lines|otras flechas y líneas
other signs|otros signos
other values|otros valores
values and error bars|valores y barras de error
other values and error bars|otros valores y barras de error
error bars|barras de error
pictures|imágenes
what is plotted|lo que está representado
how they belong together|qué corresponde a qué
pictures are not told|las imágenes no se describen
panel|panel
panels, not told apart|paneles, no descritos por separado
coloured areas|áreas coloreadas
coloured areas are not told|las áreas coloreadas no se describen
bars are not told|las barras no se describen
marked points|puntos marcados
marked points are not told|los puntos marcados no se describen
a marked point|un punto marcado
a marked point is not told|un punto marcado no se describe
a circle|un círculo
a circle is not told|un círculo no se describe
how they belong together is not told|no se indica qué corresponde a qué
in all|en total
between the labels, not told one by one|entre las etiquetas, no descritas individualmente
the values are not told|los valores no se indican
the bars stand one on another|las barras están apiladas
other values are not told|hay otros valores que no se indican
the values and error bars are not told|los valores y las barras de error no se indican
other values and error bars are not told|hay otros valores y barras de error que no se indican
error bars are not told|las barras de error no se indican
what is plotted is not told|no se describe lo que está representado
other labels are not told|hay otras etiquetas que no se indican
among them|entre ellas
the lines are not told|las líneas no se describen
arrow is not told|flecha no se describe
arrows are not told|flechas no se describen
other arrow is not told|flecha más no se describe
other arrows are not told|flechas más no se describen
arrow and other lines are not told|flecha y otras líneas no se describen
arrows and other lines are not told|flechas y otras líneas no se describen
other arrow and other lines are not told|flecha más y otras líneas no se describen
other arrows and other lines are not told|flechas más y otras líneas no se describen
arrows|flechas
other arrow|otra flecha
other arrows|otras flechas
two-way arrow|flecha en ambos sentidos
two-way arrows|flechas en ambos sentidos
other two-way arrow|otra flecha en ambos sentidos
other two-way arrows|otras flechas en ambos sentidos
plot|curva
plots|curvas
other plot|otra curva
other plots|otras curvas
bars|barras
bars in|barras en
series|series
points|puntos
coloured area|área coloreada
mesh|malla
through|por
between the labels|entre las etiquetas
joined to|unido a
and labelled|y con la etiqueta
arrow to the right|flecha hacia la derecha
arrow to the left|flecha hacia la izquierda
arrow upwards|flecha hacia arriba
arrow downwards|flecha hacia abajo
at its end|en su extremo
accepting|aceptación
accepting:|aceptación:
node:|nodo:
nodes:|nodos:
vertical line|línea vertical
inverted capital U|U mayúscula invertida
inverted capital V|V mayúscula invertida
inverted capital T|T mayúscula invertida
horizontal line|línea horizontal
normal order of|orden normal de
end normal order|fin orden normal
subject to|sujeto a
with respect to|con respecto a
is set to|se fija en
acts on|actúa sobre
is acted on by|bajo la acción de
empty-set sign|signo de conjunto vacío
double tilde|doble tilde
is compactly contained in|está contenido de forma compacta en
`,
};
