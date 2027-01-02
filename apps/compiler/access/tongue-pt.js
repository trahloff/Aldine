/** What is told of formulas and pictures in Portuguese: tongue.js. The words are those MathCAT has where it says the same, and those of a lecture where it does not. */
const FACES = { mirrored: 'espelhado', capital: 'maiúsculo', bold: 'negrito', script: 'caligráfico', handwritten: 'manuscrito', fraktur: 'gótico', blackboard: 'vazado', variant: 'variante', 'sans-serif': 'sem serifa', typewriter: 'de máquina', upright: 'reto', calligraphic: 'caligráfico', italic: 'itálico', final: 'final' };
const GREEK = { alpha: 'alfa', beta: 'beta', gamma: 'gama', delta: 'delta', epsilon: 'épsilon', zeta: 'zeta', eta: 'eta', theta: 'teta', iota: 'iota', kappa: 'capa', lambda: 'lambda', mu: 'mi', nu: 'ni', xi: 'csi', omicron: 'ômicron', pi: 'pi', rho: 'rô', sigma: 'sigma', tau: 'tau', upsilon: 'ípsilon', phi: 'fi', chi: 'qui', psi: 'psi', omega: 'ômega' };
/** The marks of a legend; whether they are feminine. */
const SHAPES = { line: ['linha', true], square: ['quadrado'], rectangle: ['retângulo'], circle: ['círculo'], triangle: ['triângulo'], diamond: ['losango'], 'check mark': ['marca de verificação', true], cross: ['cruz', true] };
const COLOURS = { red: ['vermelho', 'vermelha'], orange: ['laranja'], yellow: ['amarelo', 'amarela'], green: ['verde'], turquoise: ['turquesa'], blue: ['azul'], purple: ['roxo', 'roxa'], pink: ['rosa'], brown: ['marrom'] };
const LOOKS = { dashed: ['tracejado', 'tracejada'], dotted: ['pontilhado', 'pontilhada'], 'dash-dotted': ['de traços e pontos'], open: ['vazio', 'vazia'] };
const SHADES = { light: 'claro', dark: 'escuro' };
const agreed = ([one, other], isFeminine) => (isFeminine && other) || one;
const A = /^(?:soma|união|interseção|dupla|integral)/;

module.exports = {
  /** "dark red dashed line with an open circle" by its parts: { shade, colour, looks, shape, mark }, the mark being such parts again. */
  key: ({ shade, colour, looks, shape, mark }) => {
    const [noun, isFeminine] = SHAPES[shape];
    const tint = colour && (shade ? `${COLOURS[colour][0]} ${SHADES[shade]}` : agreed(COLOURS[colour], isFeminine));
    const inner = mark && `com ${SHAPES[mark.shape][1] ? 'uma' : 'um'} ${[SHAPES[mark.shape][0], ...mark.looks.map((l) => agreed(LOOKS[l], SHAPES[mark.shape][1]))].join(' ')}`;
    return [noun, tint, ...looks.map((l) => agreed(LOOKS[l], isFeminine)), inner].filter(Boolean).join(' ');
  },
  greek: (word) => (Object.hasOwn(GREEK, word) ? GREEK[word] : null),
  letter: (name, faces) => [name, ...(faces.includes('capital') ? [FACES.capital] : []), ...faces.filter((f) => f !== 'capital').map((f) => FACES[f])].join(' '),
  withArticle: (noun) => `${A.test(noun) ? 'a' : 'o'} ${noun}`,
  /** The article behind a word: "à soma", "no produto". */
  joined: (word, noun) => { const [, article, rest] = /^([oa]s?) (.*)$/s.exec(noun) || []; const start = { a: article?.[0] === 'a' ? '' : 'a', de: 'd', em: 'n', por: 'pel' }[word]; return article && start !== undefined ? `${word === 'a' && !start ? article.replace('a', 'à') : start + article} ${rest}` : null; },
  /** What the web page and the links of the PDF say by themselves. */
  page: { contents: 'Conteúdo', skip: 'Ir para o texto', notes: 'Notas', note: 'Nota', noteOf: (label) => `nota ${label}`, mark: 'Marca', back: 'Voltar ao texto', cited: (i, n) => `Voltar à citação ${i} de ${n}`, formula: 'Fórmula', code: 'Código', table: 'Tabela', scrolls: (name) => `${name}, deslizável`, description: 'Descrição da imagem', untitled: 'Sem título', field: 'Campo', linkTo: 'Ligação para', link: 'Ligação', here: 'destino neste documento' },
  /** An arrow of a diagram that looks two ways: dashed and hooked. */
  drawn: { arrow: 'seta', line: 'linha', from: 'de', and: 'e', dashed: 'tracejada', dotted: 'pontilhada', hooked: 'com gancho', 'two-headed': 'de duas pontas', tailed: 'com cauda', double: 'dupla', 'two-way': 'nos dois sentidos', wavy: 'ondulada', 'maps-to': 'com barra' },
  /** What MathCAT has the name of another sign for, or none: tongue.js. */
  misnamed: { letters: /[ℑℏħ]/u, signs: /[⨁⨂¨]/u, isOver: false },
  /** The dot that stands for a thing left open, beside a comma. */
  place: 'ponto médio',
  tends: 'tende a',
  saysTimes: true,
  namesSlash: true,
  dropsBrackets: true,
  limits: { and: 'e', over: 'sobre', from: 'de', to: 'até', as: 'quando', goesTo: 'tende a', above: 'acima de' },
  /** Behind how often a label stands there: (3 times). */
  sign: 'sinal',
  times: 'vezes',
  alone: { equals: 'sinal de igual', 'composed with': 'composição' },
  root: (degree) => `raiz ${degree}-ésima de`,
  negated: (said) => `não ${said}`,
  withoutIs: (said) => said.replace(/^(?:é|está) /, ''),
  micro: (unit) => (/^metros?$/.test(unit) ? `micrô${unit}` : `micro${unit}`),
  ordinal: (word) => `${word}-ésimo`,
  /** Units behind a number, one and many. */
  units: { meter: ['metro', 'metros'], second: ['segundo', 'segundos'], gram: ['grama', 'gramas'], kelvin: ['kelvin', 'kelvins'], ampere: ['ampère', 'ampères'], volt: ['volt', 'volts'], watt: ['watt', 'watts'], joule: ['joule', 'joules'], newton: ['newton', 'newtons'], tesla: ['tesla', 'teslas'], coulomb: ['coulomb', 'coulombs'], farad: ['farad', 'farads'], henry: ['henry', 'henrys'], liter: ['litro', 'litros'], hertz: ['hertz', 'hertz'], pascal: ['pascal', 'pascals'], electronvolt: ['elétron-volt', 'elétron-volts'], mole: ['mol', 'mols'], parsec: ['parsec', 'parsecs'], year: ['ano', 'anos'], radian: ['radiano', 'radianos'], steradian: ['esterradiano', 'esterradianos'], jansky: ['jansky', 'janskys'], erg: ['erg', 'ergs'], hour: ['hora', 'horas'], minute: ['minuto', 'minutos'], arcsecond: ['segundo de arco', 'segundos de arco'], arcminute: ['minuto de arco', 'minutos de arco'], ohm: ['ohm', 'ohms'], barn: ['barn', 'barns'] },
  prefixed: (prefix, unit) => { const own = { kilo: 'quilo', milli: 'mili' }[prefix] || prefix; return (/^metros?$/.test(unit) ? own.replace(/([aio])$/, (c) => ({ a: 'á', i: 'í', o: 'ô' })[c]) : own) + unit; },
  per: (unit) => `por ${unit}`,
  words: `
equals|igual a
is equal to|igual a
plus|mais
minus|menos
plus or minus|mais ou menos
minus or plus|menos ou mais
times|vezes
cross|cruz
dot|ponto
star|estrela
divided by|dividido por
over|sobre
slash|barra oblíqua
backslash|barra invertida
double slash|dupla barra oblíqua
double backslash|dupla barra invertida
is less than|menor que
is greater than|maior que
less than|menor que
greater than|maior que
is less than or equal to|menor ou igual a
is greater than or equal to|maior ou igual a
less than or equal to|menor ou igual a
greater than or equal to|maior ou igual a
is not equal to|diferente de
is not less than|não menor que
is not greater than|não maior que
is approximately|aproximadamente
is about|aproximadamente
approximately|aproximadamente
is approximately equal to|aproximadamente igual a
is approximately or equal to|aproximadamente ou exatamente igual a
is identical to|idêntico a
is equivalent to|equivalente a
is equivalent or isomorphic to|equivalente ou isomorfo a
is conjugate to|conjugado de
is similar to|semelhante a
is similar or equal to|semelhante ou igual a
is congruent to|congruente a
is isomorphic to|isomorfo a
is prime|é primo
annuity symbol|símbolo de anuidade
candrabindu|Candrabindu
corner|canto
turned comma|vírgula invertida
bridge|ponte
hook|gancho
curved arrow|seta curva
double vertical bar double left turnstile|barra vertical dupla com catraca dupla à esquerda
integral with square|integral com quadrado
open angle bracket with bar|abre parêntese angular com barra
close angle bracket with bar|fecha parêntese angular com barra
circle with horizontal bar|círculo com barra horizontal
integral with double stroke|integral com duplo traço
big double wedge|cunha dupla grande
big double vee|cunha dupla invertida grande
clockwise contour integral|integral de contorno no sentido horário
anticlockwise contour integral|integral de contorno no sentido anti-horário
fat semicolon|ponto e vírgula grosso
barred left tack|tachinha à esquerda com barra
left multimap|multiaplicação para a esquerda
left double arrow|seta dupla para a esquerda
cent sign|símbolo de cêntimo
dotless i|i sem ponto
dotless j|j sem ponto
stroke|traço
turned Y|Y invertido
precedes or is similar to|precede ou é semelhante a
succeeds or is similar to|sucede ou é semelhante a
union with dot|união com ponto
and is prime|e é primo
is left adjoint to|adjunto à esquerda de
derives and is|prova e é
derived from|provado por
is proportional to|proporcional a
is asymptotically equal to|assintoticamente igual a
is asymptotically equivalent to|assintoticamente equivalente a
is distributed as|distribuído como
is indifferent to|indiferente a
is distributed as, or similar to,|distribuído como, ou semelhante a,
scales as|escala como
is up to constants at most|é, a menos de constantes, no máximo
is up to constants at least|é, a menos de constantes, no mínimo
is up to constants equal to|é, a menos de constantes, igual a
is much less than|muito menor que
is much greater than|muito maior que
much less than|muito menor que
much greater than|muito maior que
is very much less than|muitíssimo menor que
is very much greater than|muitíssimo maior que
is absolutely continuous with respect to|absolutamente contínuo em relação a
is way below|está bem abaixo de
is less than or about|menor ou aproximadamente igual a
is greater than or about|maior ou aproximadamente igual a
is less than or greater than|menor ou maior que
is greater than or less than|maior ou menor que
is less than equal to or greater than|menor, igual ou maior que
is greater than equal to or less than|maior, igual ou menor que
less than above double line equal above greater than|menor acima de igual acima de maior
greater than above double line equal above less than|maior acima de igual acima de menor
is less than with dot|menor que, com ponto
is greater than with dot|maior que, com ponto
is less than, not equal to|menor e não igual a
is greater than, not equal to|maior e não igual a
is less than but not equal to|menor mas não igual a
is greater than but not equal to|maior mas não igual a
is less than but not equivalent to|menor mas não equivalente a
is greater than but not equivalent to|maior mas não equivalente a
is less than and not approximate|menor e não aproximado a
is greater than and not approximate|maior e não aproximado a
slanted equal to or less than|igual inclinado ou menor que
slanted equal to or greater than|igual inclinado ou maior que
is less than or equal to, with a dot,|menor ou igual a, com um ponto,
is greater than or equal to, with a dot,|maior ou igual a, com um ponto,
curly greater than|maior curvo
curly less than|menor curvo
curly greater than or equal to|maior curvo ou igual
curly less than or equal to|menor curvo ou igual
is preferred to|é preferido a
is less preferred than|é menos preferido que
is at least as preferred as|é pelo menos tão preferido quanto
is at most as preferred as|é no máximo tão preferido quanto
is better than|melhor que
is worse than|pior que
is at least as good as|é pelo menos tão bom quanto
is at most as good as|é no máximo tão bom quanto
dominates|domina
is dominated by|é dominado por
strictly dominates|domina estritamente
is strictly dominated by|é dominado estritamente por
majorizes|majoriza
is majorized by|é majorizado por
is finer than|mais fino que
is coarser than|mais grosso que
is finer than or equal to|mais fino ou igual a
is coarser than or equal to|mais grosso ou igual a
precedes, with a dot,|precede, com um ponto,
succeeds, with a dot,|sucede, com um ponto,
is covered by|é coberto por
covers|cobre
is strictly majorized by|é estritamente majorizado por
strictly majorizes|majoriza estritamente
precedes|precede
succeeds|sucede a
precedes or equals|precede ou é igual a
succeeds or equals|sucede ou é igual a
does not precede|não precede
does not succeed|não sucede a
precedes or is about|precede ou é aproximadamente
succeeds or is about|sucede ou é aproximadamente
precedes but is not equal to|precede mas não é igual a
succeeds but is not equal to|sucede mas não é igual a
precedes, not equal to,|precede, não igual a,
succeeds, not equal to,|sucede, não igual a,
precedes but is not equivalent to|precede mas não é equivalente a
succeeds but is not equivalent to|sucede mas não é equivalente a
precedes above not almost equal to|precede acima de não aproximadamente igual a
succeeds above not almost equal to|sucede acima de não aproximadamente igual a
equals or precedes|igual a ou precede
equals or succeeds|igual a ou sucede a
is an elementary submodel of|é um submodelo elementar de
is of the same order as|da mesma ordem que
is defined as|definido como
defines|define
corresponds to|corresponde a
is geometrically equal to|geometricamente igual a
is approximately equal to or the image of|aproximadamente igual a ou a imagem de
is the image of or approximately equal to|é a imagem de ou aproximadamente igual a
equals, with a dot above,|igual a, com um ponto acima,
equals, with a dot below,|igual a, com um ponto abaixo,
equals, with a ring above,|igual a, com um anel acima,
equals, with a ring in it,|igual a, com um anel dentro,
equals, with a v above,|igual a, com um v acima,
equals, with an arc above,|igual a, com um arco acima,
equals, with a star above,|igual a, com uma estrela acima,
equals, with a tilde above,|igual a, com um til acima,
equals, with a bump,|igual a, com uma saliência,
equals, with two bumps,|igual a, com duas saliências,
equals sign with tilde|sinal de igual com til
similar-or-equal sign|sinal semelhante ou igual
is congruent, not equal to,|congruente, não igual a,
reversed tilde|til invertido
reversed tilde equals|til invertido igual
reversed similar to|semelhante invertido a
reversed similar or equal to|semelhante invertido ou igual a
minus over tilde|menos acima de til
triple tilde|triplo til
is transverse to|transversal a
is not perpendicular to|não perpendicular a
is perpendicular to|perpendicular a
perpendicular to|perpendicular a
perpendicular|perpendicular
perpendicular sign|sinal perpendicular
perp|ortogonal
is singular to|singular em relação a
is parallel to|paralelo a
is not parallel to|não paralelo a
parallel to|paralelo a
parallel|paralelo
equal and parallel to|igual e paralelo a
exactly divides|divide exatamente
divides|divide
does not divide|não divide
is independent of|independente de
is not independent of|não independente de
converges weakly to|converge fracamente para
converges in distribution to|converge em distribuição para
is a subgroup of|é um subgrupo de
is a normal subgroup of|é um subgrupo normal de
is a partition of|é uma partição de
satisfies|satisfaz
supports|sustenta
does not satisfy|não satisfaz
does not support|não sustenta
forces|força
does not force|não força
proves|prova
does not prove|não prova
models|satisfaz
does not model|não satisfaz
asserts|afirma
between|entre
in|em
not in|não em
contains|contém
does not contain|não contém
is a subset of|subconjunto de
is a subset of or equal to|subconjunto de ou igual a
is a superset of|superconjunto de
is a superset of or equal to|superconjunto de ou igual a
is a proper subset of|subconjunto próprio de
is a proper superset of|superconjunto próprio de
is not a subset of|não subconjunto de
is not a subset of or equal to|não subconjunto de nem igual a
is not a superset of|não superconjunto de
is not a superset of or equal to|não superconjunto de nem igual a
double subset|duplo subconjunto
double superset|duplo superconjunto
square subset|subconjunto quadrado
square superset|superconjunto quadrado
square subset or equal|subconjunto quadrado ou igual
square superset or equal|superconjunto quadrado ou igual
square subset, not equal|subconjunto quadrado, não igual
square superset, not equal|superconjunto quadrado, não igual
union|união
intersection|interseção
the union of|a união de
the intersection of|a interseção de
double intersection|dupla interseção
double union|dupla união
intersection with dot|interseção com ponto
disjoint union|união disjunta
square union|união quadrada
square intersection|interseção quadrada
double square union|dupla união quadrada
double square intersection|dupla interseção quadrada
set minus|menos o conjunto
the empty set|o conjunto vazio
and|e lógico
or|ou lógico
not|não
double wedge|cunha dupla
double vee|cunha dupla invertida
double barred wedge|cunha com dupla barra
wedge with a dot|cunha com ponto
vee with a dot|cunha invertida com ponto
curly wedge|cunha curva
curly vee|cunha curva invertida
nand|não e
wedge|cunha
vee|cunha invertida
exclusive or|ou exclusivo
reversed not|não invertido
for all|para todo
there exists|existe
there exists a unique|existe um único
there is no|não existe
therefore|portanto
because|porque
where|onde
such that|tal que
given|dado
bottom|bottom
top|top
implies|implica
does not imply|não implica
is implied by|implicado por
if and only if|se e somente se
not if and only if|não equivale a
strictly implies|implica estritamente
is strictly implied by|implicado estritamente por
linear implication|implicação linear
complement|complemento
to|para
does not converge weakly to|não converge fracamente para
does not go to|não vai para
the number of|o número de
is of the order of|é da ordem de
goes to, as|vai para, quando
goes to|vai para
from above|por valores superiores
from below|por valores inferiores
leads to|leva a
maps to|é levado em
maps from|é imagem de
maps onto|é levado sobrejetivamente em
embeds into|mergulha em
does not embed into|não mergulha em
restricted to|restrito a
in equilibrium with|em equilíbrio com
yields|dá
does not yield|não dá
arrow|seta
right arrow|seta para a direita
left arrow|seta para a esquerda
up arrow|seta para cima
down arrow|seta para baixo
left right arrow|seta para a esquerda e a direita
up down arrow|seta para cima e para baixo
up right arrow|seta para cima à direita
up left arrow|seta para cima à esquerda
down right arrow|seta para baixo à direita
down left arrow|seta para baixo à esquerda
double arrow|seta dupla para a direita
right double arrow|seta dupla para a direita
double left arrow|seta dupla para a esquerda
double up arrow|seta dupla para cima
double down arrow|seta dupla para baixo
double up down arrow|seta dupla para cima e para baixo
double up right arrow|seta dupla para cima à direita
double down right arrow|seta dupla para baixo à direita
double up left arrow|seta dupla para cima à esquerda
double down left arrow|seta dupla para baixo à esquerda
triple right arrow|seta tripla para a direita
triple left arrow|seta tripla para a esquerda
triple up arrow|seta tripla para cima
triple down arrow|seta tripla para baixo
right arrow with stroke|seta riscada para a direita
left arrow with stroke|seta riscada para a esquerda
left right arrow with stroke|seta riscada para a esquerda e a direita
dashed arrow|seta tracejada
dashed right arrow|seta tracejada para a direita
dashed left arrow|seta tracejada para a esquerda
dashed up arrow|seta tracejada para cima
dashed down arrow|seta tracejada para baixo
hooked arrow|seta com gancho
two-headed arrow|seta de duas pontas
two-headed left arrow|seta de duas pontas para a esquerda
two-headed up arrow|seta de duas pontas para cima
two-headed down arrow|seta de duas pontas para baixo
maps-to arrow|seta de aplicação
equilibrium arrow|seta de equilíbrio
right arrow with tail|seta com cauda para a direita
left arrow with tail|seta com cauda para a esquerda
left arrow with hook|seta com gancho para a esquerda
right arrow with hook|seta com gancho para a direita
left arrow with loop|seta com laço para a esquerda
right arrow with loop|seta com laço para a direita
up right arrow with hook|seta com gancho para cima à direita
up left arrow with hook|seta com gancho para cima à esquerda
down right arrow with hook|seta com gancho para baixo à direita
down left arrow with hook|seta com gancho para baixo à esquerda
left right wave arrow|seta ondulada para a esquerda e a direita
wavy left arrow|seta ondulada para a esquerda
wavy right arrow|seta ondulada para a direita
long wavy right arrow|seta ondulada longa para a direita
arrow turning left|seta que vira à esquerda
arrow turning right|seta que vira à direita
down arrow turning left|seta para baixo que vira à esquerda
down arrow turning right|seta para baixo que vira à direita
up arrow with tip left|seta para cima com ponta à esquerda
up arrow with tip right|seta para cima com ponta à direita
up arrow from a bar|seta para cima a partir de uma barra
down arrow from a bar|seta para baixo a partir de uma barra
open right arrow|seta aberta para a direita
open left arrow|seta aberta para a esquerda
open left right arrow|seta aberta para a esquerda e a direita
arrow up right and down left|seta para cima à direita e para baixo à esquerda
arrow up left and down right|seta para cima à esquerda e para baixo à direita
clockwise circle arrow|seta circular no sentido horário
anticlockwise circle arrow|seta circular no sentido anti-horário
two right arrows|duas setas para a direita
two left arrows|duas setas para a esquerda
two up arrows|duas setas para cima
two down arrows|duas setas para baixo
left and right arrows|setas para a esquerda e para a direita
right and left arrows|setas para a direita e para a esquerda
up and down arrows|setas para cima e para baixo
down and up arrows|setas para baixo e para cima
right harpoon|arpão para a direita
left harpoon|arpão para a esquerda
right harpoon down|arpão inferior para a direita
left harpoon down|arpão inferior para a esquerda
up harpoon|arpão para cima
down harpoon|arpão para baixo
down harpoon left|arpão esquerdo para baixo
right and left harpoons|arpões para a direita e a esquerda
left and right harpoons|arpões para a esquerda e a direita
up and down harpoon|arpão para cima e para baixo
up and down harpoons|arpões para cima e para baixo
down and up harpoons|arpões para baixo e para cima
left up right down harpoon|arpão esquerda acima, direita abaixo
left down right up harpoon|arpão esquerda abaixo, direita acima
two left harpoons|dois arpões para a esquerda
two right harpoons|dois arpões para a direita
two up harpoons|dois arpões para cima
two down harpoons|dois arpões para baixo
lightning bolt|raio
infinity|infinito
partial|parcial
nabla|nabla
nabla squared|nabla ao quadrado
sum|soma
product|produto
coproduct|coproduto
integral|integral
contour integral|integral de contorno
double integral|integral dupla
triple integral|integral tripla
quadruple integral|integral quádrupla
multiple integral|integral múltipla
surface integral|integral de superfície
volume integral|integral de volume
mean integral|integral média
slashed integral|integral com barra
circulation integral|integral de circulação
clockwise integral|integral no sentido horário
anticlockwise integral|integral no sentido anti-horário
upper integral|integral superior
lower integral|integral inferior
sum integral|soma integral
sum modulo two|soma módulo dois
integral with intersection|integral com interseção
integral with union|integral com união
integral with a times sign|integral com sinal de vezes
tensor product|produto tensorial
direct sum|soma direta
tensor|tensor
composed with|composto com
concatenated with|concatenado com
circle|círculo
equals in distribution|igual em distribuição a
pushforward|medida imagem
caret|acento circunflexo
circle sign|sinal de círculo
elementwise times|vezes, elemento a elemento,
circled dot|ponto em círculo
circled plus|mais em círculo
circled minus|menos em círculo
circled times|vezes em círculo
circled slash|barra oblíqua em círculo
circled backslash|barra invertida em círculo
circled star|estrela em círculo
circled ring|anel em círculo
circled dash|traço em círculo
circled bar|barra em círculo
circled equals|igual em círculo
circled division|divisão em círculo
circled less than|menor em círculo
circled greater than|maior em círculo
circled|em círculo
boxed plus|mais em quadro
boxed minus|menos em quadro
boxed times|vezes em quadro
boxed dot|ponto em quadro
boxed star|estrela em quadro
boxed slash|barra oblíqua em quadro
boxed backslash|barra invertida em quadro
boxed circle|círculo em quadro
boxed square|quadrado em quadro
box divided in two|quadro dividido em dois
left semidirect product|produto semidireto à esquerda
right semidirect product|produto semidireto à direita
wreath product|produto coroa
shuffle product|produto de embaralhamento
interior product|produto interior
right interior product|produto interior à direita
Hermitian conjugate|conjugado hermitiano
original of|original de
image of|imagem de
multimap|multiaplicação
double multimap|dupla multiaplicação
monus|monus
dot plus|mais com ponto
minus with a dot below|menos com ponto abaixo
times with a dot|vezes com ponto
division times|vezes de divisão
join|junção
meet|ínfimo
relative to|em relação a
convolved with|convolvido com
interleaved with|intercalado com
interleaving|intercalação
par|par
proportion|proporção
dash colon|traço dois-pontos
restricted|restrito
dual|dual
transpose|transposta
dagger|adaga
double dagger|adaga dupla
prime|linha
double prime|duas linhas
triple prime|três linhas
back prime|linha invertida
reversed prime|linha invertida
upper shriek|exclamação superior
lower shriek|exclamação inferior
hash|cerquilha
asterisk|asterisco
bullet|marcador
root|raiz
bar|barra
hat|chapéu
check|caron
breve|breve
vector|vetor
tilde|til
tilde sign|sinal de til
acute|acento agudo
grave|acento grave
double dot|dois pontos acima
triple dot|três pontos acima
four dots|quatro pontos acima
ring|anel
arc|arco
indent|recuo
italic|itálico
underlined|sublinhado
underscore|sublinha
with stroke|riscado
factorial|fatorial
double factorial|duplo fatorial
exclamation mark|ponto de exclamação
question mark|ponto de interrogação
percent|por cento
per mille|por mil
degrees|graus
degrees Celsius|graus Celsius
degrees Fahrenheit|graus Fahrenheit
angle|ângulo
measured angle|ângulo medido
spherical angle|ângulo esférico
right angle|ângulo reto
diameter|diâmetro
diameter or average|diâmetro ou média
ell|l
h bar|h cortado
Weierstrass p|p de Weierstrass
turned G|G virado
turned F|F virado
eth|eth
digamma|digamma
aleph|alef
beth|bet
gimel|guimel
daleth|dalet
lambda bar|lambda barra
mho|mho
the sum|a soma
the integers|os inteiros
imaginary unit|unidade imaginária
imaginary i|i imaginário
the real part of|a parte real de
the imaginary part of|a parte imaginária de
the signum of|o sinal de
the Legendre symbol of|o símbolo de Legendre de
the Jacobi symbol of|o símbolo de Jacobi de
the Kronecker symbol of|o símbolo de Kronecker de
end symbol|fim símbolo
the transpose of|a transposta de
to the power|elevado a
end power|fim potência
end power,|fim potência,
to the|elevado a
squared|ao quadrado
cubed|ao cubo
superscript|sobrescrito
end superscript|fim sobrescrito
left superscript|sobrescrito à esquerda
left sub|subscrito à esquerda
sub|subscrito
mark|marca
envelope|envelope
open star|estrela aberta
end sub|fim subscrito
quantity|quantidade
end quantity|fim quantidade
choose|binomial
multichoose|binomial com repetição
the fraction|fração
end fraction|fim fração
with nothing|sem nada
the rule|a regra
end rule|fim regra
without premise|sem premissa
gives|dá
the square root of|raiz quadrada de
the cube root of|raiz cúbica de
end root|fim raiz
boxed|em quadro
end boxed|fim quadro
crossed out|riscado
end crossed out|fim riscado
becomes|torna-se
the part|a parte
end part|fim parte
labelled|com o rótulo
above|acima
below|abaixo
with|com
with dot above|com ponto acima
with arrow above|com seta acima
with left arrow above|com uma seta para a esquerda acima
with right arrow above|com uma seta para a direita acima
with left right arrow above|com seta para a esquerda e a direita acima
with diaeresis|com trema
with acute accent|com acento agudo
with grave accent|com acento grave
with circumflex|com acento circunflexo
with cedilla|com cedilha
evaluated at|avaliado em
evaluated from|avaliado de
at|em
of|de
from|de
for|para
end range|fim intervalo
if|se
otherwise|caso contrário
direct limit|limite direto
inverse limit|limite inverso
limit|limite
limit superior|limite superior
limit inferior|limite inferior
a table of|tabela de
a matrix of|matriz de
with a line after column|com um traço após a coluna
with a line after row|com um traço após a linha
and after row|e após a linha
and column|e a coluna
and row|e a linha
with a line between all columns|com um traço entre todas as colunas
with a line between all rows|com um traço entre todas as linhas
and between all rows|e entre todas as linhas
between all columns|entre todas as colunas
between all rows|entre todas as linhas
rows|linhas
row|linha
columns|colunas
column|coluna
end table|fim tabela
end matrix|fim matriz
blank|vazio
a value in|um valor em
cases|casos
case|caso
end cases|fim casos
per minute|por minuto
end brace|fim chave
a diagram of boxes|diagrama de caixas
a diagram of|diagrama de
end diagram|fim diagrama
one row|uma linha
after|após
free|livres
bra|bra
end bra|fim bra
ket|ket
end ket|fim ket
norm|norma
equation|equação
equations|equações
comment:|comentário:
next|seguinte
open paren|abre parêntese
close paren|fecha parêntese
paren|parêntese
double paren|abre parêntese duplo
close double paren|fecha parêntese duplo
open double paren|abre parêntese duplo
open bracket|abre colchete
close bracket|fecha colchete
open double bracket|abre colchete duplo
close double bracket|fecha colchete duplo
open brace|abre chave
close brace|fecha chave
open double brace|abre chave dupla
close double brace|fecha chave dupla
open angle bracket|abre parêntese angular
close angle bracket|fecha parêntese angular
open double angle bracket|abre parêntese angular duplo
close double angle bracket|fecha parêntese angular duplo
open floor|abre piso
close floor|fecha piso
open ceiling|abre teto
close ceiling|fecha teto
open bag|abre saco
close bag|fecha saco
open moustache|abre bigode
close moustache|fecha bigode
open tortoise shell bracket|abre colchete de tartaruga
close tortoise shell bracket|fecha colchete de tartaruga
upper left corner|canto superior esquerdo
upper right corner|canto superior direito
lower left corner|canto inferior esquerdo
lower right corner|canto inferior direito
open quote|abre aspas
close quote|fecha aspas
vertical bar|barra vertical
double vertical bar|barra vertical dupla
triple vertical bar|barra vertical tripla
white bar|barra branca
right turnstile|catraca à direita
left tack|tachinha à esquerda
turnstile with two vertical bars|catraca com duas barras verticais
Lie derivative|derivada de Lie
pound sign|sinal de libra
double down tack|tachinha dupla para baixo
left double tack|tachinha dupla à esquerda
double vertical bar double right turnstile|barra vertical dupla com catraca dupla à direita
triple vertical bar right turnstile|barra vertical tripla com catraca à direita
negated double vertical bar double right turnstile|barra vertical dupla com catraca dupla à direita negada
intercal|intercal
dot dot dot|reticências
dot dot|ponto ponto
vertical dots|pontos verticais
diagonal dots|pontos em diagonal
rising diagonal dots|pontos em diagonal ascendente
comma|vírgula
semicolon|ponto e vírgula
colon|dois-pontos
period|ponto
point|vírgula
dash|traço
section sign|sinal de seção
paragraph sign|sinal de parágrafo
visible space|espaço visível
at sign|arroba
ampersand|e comercial
copyright|copyright
close up|juntar
unknown symbol|símbolo desconhecido
apostrophe|apóstrofo
pounds|libras
dollar|dólar
dollars|dólares
euro|euro
yen|iene
triangle|triângulo
small|pequeno
small triangle|triângulo pequeno
left triangle|triângulo para a esquerda
right triangle|triângulo para a direita
down triangle|triângulo para baixo
left triangle or equal|triângulo para a esquerda ou igual
right triangle or equal|triângulo para a direita ou igual
black triangle|triângulo preto
black right triangle|triângulo preto para a direita
black left triangle|triângulo preto para a esquerda
black down triangle|triângulo preto para baixo
square|quadrado
black square|quadrado preto
black circle|círculo preto
diamond|losango
black diamond|losango preto
diamond with a dot|losango com ponto
lozenge|lisonja
black lozenge|lisonja preta
rectangle|retângulo
ellipse|elipse
black ellipse|elipse preta
check mark|marca de verificação
smile|sorriso
frown|carranca
sharp|sustenido
flat|bemol
natural|bequadro
Maltese cross|cruz de Malta
dangerous bend|curva perigosa
clubs|paus
hearts|copas
spades|espadas
black hearts|copas pretas
white clubs|paus brancos
white spades|espadas brancas
star of David|estrela de Davi
moon|lua
sun|Sol
Mercury|Mercúrio
Venus|Vênus
Earth|Terra
Mars|Marte
Jupiter|Júpiter
Saturn|Saturno
Uranus|Urano
Neptune|Netuno
Pluto|Plutão
alternating current|corrente alternada
single bond|ligação simples
double bond|ligação dupla
triple bond|ligação tripla
dotted bond|ligação pontilhada
end of proof|fim da demonstração
tangential|tangencial
sine|seno
cosine|cosseno
tangent|tangente
cotangent|cotangente
natural log|logaritmo natural
determinant|determinante
exponential|exponencial
exponential of|exponencial de
meters|metros
seconds|segundos
grams|gramas
kelvins|kelvins
watts|watts
amperes|ampères
volts|volts
liters|litros
joules|joules
newtons|newtons
teslas|teslas
farads|farads
henries|henrys
hertz|hertz
coulombs|coulombs
pascals|pascals
radians|radianos
arcseconds|segundos de arco
arcminutes|minutos de arco
moles|mols
molar|molar
gauss|gauss
janskys|janskys
electronvolts|elétron-volts
ohms|ohms
kilohms|quiloohms
megohms|megaohms
barns|barns
hours|horas
minutes|minutos
gigaohms|gigaohms
teraohms|teraohms
milliohms|miliohms
nanoohms|nanoohms
picoohms|picoohms
microohms|microohms
asymptotic sign|sinal assintótico
equivalence sign|sinal de equivalência
isomorphism sign|sinal de isomorfismo
coproduct sign|sinal de coproduto
parallel sign|sinal paralelo
star sign|sinal de estrela
bowtie|laço
box|caixa
hyphen|hífen
multiset union|união de multiconjuntos
two-headed right arrow|seta de duas pontas para a direita
is right arrow with hook|seta com gancho para a direita
is less than or similar to|menor ou semelhante a
is greater than or similar to|maior ou semelhante a
is linearly equivalent to|linearmente equivalente a
is majorised by|é majorizado por
does not dominate|não domina
does not prove or equal|não prova nem é igual a
does not precede or equal|não precede nem é igual a
does not succeed or equal|não sucede nem é igual a
does not scale as|não escala como
does not majorize|não majoriza
does not strictly dominate|não domina estritamente
rewrites to|reescreve-se como
turned subset of or equal to|subconjunto virado ou igual
slanted equals|igual inclinado
is exact|exato
exact|exato
big wedge|cunha grande
big vee|cunha invertida grande
inverse|inversa
inverse transpose|transposta inversa
five-pointed star|estrela de cinco pontas
superscript triangle down|triângulo para baixo sobrescrito
hyperbolic sine|seno hiperbólico
hyperbolic cosine|cosseno hiperbólico
hyperbolic tangent|tangente hiperbólica
the absolute value of|valor absoluto de
end absolute value|fim valor absoluto
end norm|fim norma
end drawing|fim desenho
with repeating digit|com dígito periódico
with repeating digits|com dígitos periódicos
the word sub|a palavra sub
the word end|a palavra end
the word over|a palavra over
essential supremum|supremo essencial
essential infimum|ínfimo essencial
about|aproximadamente
slanted|inclinado
equals with|igual, com
probability|probabilidade
trace|traço
inner|interior
an arrow|uma seta
another arrow|outra seta
the arrow labelled|a seta com o rótulo
the arrow from|a seta de
the first arrow from|a primeira seta de
the second arrow from|a segunda seta de
the third arrow from|a terceira seta de
a point between|um ponto entre
arrow from|seta de
dashed arrow from|seta tracejada de
double arrow from|seta dupla de
triple arrow from|seta tripla de
hooked arrow from|seta com gancho de
arrow with a double head|seta com ponta dupla
arrow with a double head from|seta com ponta dupla de
tailed arrow from|seta com cauda de
two-way arrow from|seta nos dois sentidos de
wavy arrow from|seta ondulada de
maps-to arrow from|seta de aplicação de
line from|linha de
dashed line from|linha tracejada de
double line from|linha dupla de
wavy line from|linha ondulada de
equal sign from|sinal de igual de
corner sign|sinal de canto
itself|si mesma
each cell of row|cada célula da linha
each cell of column|cada célula da coluna
to the next|para a seguinte
to the one before|para a anterior
to the one below|para a de baixo
to the one above|para a de cima
one-to-one|um a um
empty|vazio
Figure|Figura
Table|Tabela
no description by the author yet|ainda sem descrição
its name in the source, no description by the author yet|seu nome na fonte, ainda sem descrição
see the description of|ver a descrição de
the figure before it|a figura anterior
part|parte
drawing with arrows|desenho com setas
drawing with the labels|desenho com os rótulos
drawing with the label|desenho com o rótulo
with arrows|com setas
with the labels|com os rótulos
with the label|com o rótulo
drawing with title:|desenho com título:
drawing with|desenho com
drawing without a description|desenho sem descrição
picture with the labels|imagem com os rótulos
picture with the label|imagem com o rótulo
picture with the words|imagem com as palavras
picture with the word|imagem com a palavra
picture with|imagem com
the labels|os rótulos
the label|o rótulo
the words|as palavras
the word|a palavra
different labels|rótulos diferentes
many different labels|muitos rótulos diferentes
title:|título:
legend:|legenda:
legend for all panels|legenda de todos os painéis
x axis:|eixo x:
y axis:|eixo y:
y axis on the right:|eixo y à direita:
z axis:|eixo z:
x axis|eixo x
y axis|eixo y
z axis|eixo z
numbers|números
number|número
dotted arrow|seta pontilhada
dotted arrow from|seta pontilhada de
dotted line from|linha pontilhada de
thick arrow from|seta grossa de
thick line from|linha grossa de
thick dashed arrow from|seta grossa tracejada de
thick dashed line from|linha grossa tracejada de
thick dotted arrow from|seta grossa pontilhada de
thick dotted line from|linha grossa pontilhada de
thick two-way arrow from|seta grossa nos dois sentidos de
colour bar:|escala de cores:
colour bar|escala de cores
names|nomes
name|nome
drawing with tree:|desenho com árvore:
picture with tree:|imagem com árvore:
drawing with a tree of|desenho com uma árvore de
tree:|árvore:
a tree of|uma árvore de
nodes in|nós em
levels|níveis
under|abaixo de
edge|aresta
a node without words|um nó sem palavras
the label beginning|um rótulo que começa por
the first|o primeiro
the second|o segundo
the third|o terceiro
the fourth|o quarto
the fifth|o quinto
the sixth|o sexto
the seventh|o sétimo
the eighth|o oitavo
the ninth|o nono
the tenth|o décimo
is at most a constant times|no máximo uma constante vezes
is at least a constant times|pelo menos uma constante vezes
is at most a constant depending on|no máximo uma constante dependendo de
is at least a constant depending on|pelo menos uma constante dependendo de
a picture|uma imagem
the real part|parte real
the imaginary part|parte imaginária
plus sign|sinal de mais
minus sign|sinal de menos
drawing:|desenho:
turnstile|catraca
presuperscript|sobrescrito à esquerda
presubscript|subscrito à esquerda
modulo|módulo
equivalence|equivalência
equals sign|sinal de igual
cup|sinal de união
cap|sinal de interseção
subset sign|sinal de subconjunto
superset sign|sinal de superconjunto
subset or equal sign|sinal de subconjunto ou igual
superset or equal sign|sinal de superconjunto ou igual
boxed text|texto emoldurado
much-less-than sign|sinal de muito menor
much-greater-than sign|sinal de muito maior
back to|voltar a
red|vermelho
all red|tudo em vermelho
green|verde
all green|tudo em verde
blue|azul
all blue|tudo em azul
orange|laranja
all orange|tudo em laranja
brown|marrom
all brown|tudo em marrom
purple|roxo
all purple|tudo em roxo
pink|rosa
all pink|tudo em rosa
turquoise|turquesa
all turquoise|tudo em turquesa
violet|violeta
all violet|tudo em violeta
lavender|lavanda
all lavender|tudo em lavanda
lilac|lilás
all lilac|tudo em lilás
magenta|magenta
all magenta|tudo em magenta
teal|verde-azulado
all teal|tudo em verde-azulado
cyan|ciano
all cyan|tudo em ciano
grey|cinza
all grey|tudo em cinza
shaded|sombreado
all italic|tudo em itálico
all shaded|tudo sombreado
olive|verde-oliva
all olive|tudo em verde-oliva
yellow|amarelo
all yellow|tudo em amarelo
light red|vermelho-claro
all light red|tudo em vermelho-claro
light green|verde-claro
all light green|tudo em verde-claro
light blue|azul-claro
all light blue|tudo em azul-claro
light orange|laranja-claro
all light orange|tudo em laranja-claro
light brown|marrom-claro
all light brown|tudo em marrom-claro
light purple|roxo-claro
all light purple|tudo em roxo-claro
light pink|rosa-claro
all light pink|tudo em rosa-claro
light turquoise|turquesa-claro
all light turquoise|tudo em turquesa-claro
light yellow|amarelo-claro
all light yellow|tudo em amarelo-claro
dark red|vermelho-escuro
all dark red|tudo em vermelho-escuro
dark green|verde-escuro
all dark green|tudo em verde-escuro
dark blue|azul-escuro
all dark blue|tudo em azul-escuro
dark orange|laranja-escuro
all dark orange|tudo em laranja-escuro
dark brown|marrom-escuro
all dark brown|tudo em marrom-escuro
dark purple|roxo-escuro
all dark purple|tudo em roxo-escuro
dark pink|rosa-escuro
all dark pink|tudo em rosa-escuro
dark turquoise|turquesa-escuro
all dark turquoise|tudo em turquesa-escuro
dark yellow|amarelo-escuro
all dark yellow|tudo em amarelo-escuro
all bold|tudo em negrito
all numbers bold|todos os números em negrito
all numbers italic|todos os números em itálico
struck out|riscado
end struck out|fim do texto riscado
the same author or authors|mesmo autor ou mesmos autores
reference|referência
references|referências
badge:|selo:
ORCID|ORCID
Creative Commons|Creative Commons
labels|rótulos
labels:|rótulos:
labels in|rótulos em
labels on the left:|rótulos à esquerda:
labels above:|rótulos em cima:
labels above all:|rótulos acima de tudo:
above all:|acima de tudo:
below all:|abaixo de tudo:
between them:|entre eles:
on the left:|à esquerda:
in the middle:|no meio:
on the right:|à direita:
at the top left:|em cima à esquerda:
at the top right:|em cima à direita:
at the bottom left:|embaixo à esquerda:
at the bottom right:|embaixo à direita:
above:|em cima:
below:|embaixo:
numbers in|números em
other number|outro número
other numbers|outros números
the number|o número
the other number|o outro número
from left to right|da esquerda para a direita
from top to bottom|de cima para baixo
from bottom to top|de baixo para cima
value|valor
values|valores
line|linha
lines|linhas
other line|outra linha
other lines|outras linhas
other parts|outras partes
other lines are not told|há outras linhas que não são descritas
the lines and arrows are not told|as linhas e setas não são descritas
other lines and arrows are not told|há outras linhas e setas que não são descritas
other signs are not told|há outros sinais que não são ditos
other parts are not told|há outras partes que não são descritas
name not told|nome não dito
the legend is not told|a legenda não é descrita
there may be more words|pode haver mais palavras
up to|até
loops from a label to itself|laços de um rótulo para si mesmo
loop from a label to itself|laço de um rótulo para si mesmo
the numbers are not told|os números não são ditos
other numbers are not told|há outros números que não são ditos
other words are not told|há outras palavras que não são ditas
the labels are not told|os rótulos não são ditos
not told:|não descrito:
other labels|outros rótulos
other labels:|outros rótulos:
another label:|outro rótulo:
lines and arrows|linhas e setas
other lines and arrows|outras linhas e setas
arrows and other lines|setas e outras linhas
other arrows and other lines|outras setas e linhas
other signs|outros sinais
other values|outros valores
values and error bars|valores e barras de erro
other values and error bars|outros valores e barras de erro
error bars|barras de erro
pictures|imagens
what is plotted|o que está representado
how they belong together|o que pertence a quê
pictures are not told|as imagens não são descritas
panel|painel
panels, not told apart|painéis, não descritos separadamente
coloured areas|áreas coloridas
coloured areas are not told|as áreas coloridas não são descritas
bars are not told|as barras não são descritas
marked points|pontos marcados
marked points are not told|os pontos marcados não são descritos
a marked point|um ponto marcado
a marked point is not told|um ponto marcado não é descrito
a circle|um círculo
a circle is not told|um círculo não é descrito
how they belong together is not told|não está indicado o que pertence a quê
in all|ao todo
between the labels, not told one by one|entre os rótulos, não descritas individualmente
the values are not told|os valores não são ditos
the bars stand one on another|as barras estão empilhadas
other values are not told|há outros valores que não são ditos
the values and error bars are not told|os valores e as barras de erro não são ditos
other values and error bars are not told|há outros valores e barras de erro que não são ditos
error bars are not told|as barras de erro não são ditas
what is plotted is not told|o que está representado não é descrito
other labels are not told|há outros rótulos que não são ditos
among them|entre eles
the lines are not told|as linhas não são descritas
arrow is not told|seta não é descrita
arrows are not told|setas não são descritas
other arrow is not told|outra seta não é descrita
other arrows are not told|outras setas não são descritas
arrow and other lines are not told|seta e outras linhas não são descritas
arrows and other lines are not told|setas e outras linhas não são descritas
other arrow and other lines are not told|outra seta e outras linhas não são descritas
other arrows and other lines are not told|outras setas e outras linhas não são descritas
arrows|setas
other arrow|outra seta
other arrows|outras setas
two-way arrow|seta nos dois sentidos
two-way arrows|setas nos dois sentidos
other two-way arrow|outra seta nos dois sentidos
other two-way arrows|outras setas nos dois sentidos
plot|curva
plots|curvas
other plot|outra curva
other plots|outras curvas
bars|barras
bars in|barras em
series|séries
points|pontos
coloured area|área colorida
mesh|malha
through|por
between the labels|entre os rótulos
joined to|ligado a
and labelled|e com o rótulo
arrow to the right|seta para a direita
arrow to the left|seta para a esquerda
arrow upwards|seta para cima
arrow downwards|seta para baixo
at its end|na ponta
accepting|aceitação
accepting:|aceitação:
node:|nó:
nodes:|nós:
vertical line|linha vertical
inverted capital U|U maiúsculo invertido
inverted capital V|V maiúsculo invertido
inverted capital T|T maiúsculo invertido
horizontal line|linha horizontal
normal order of|ordem normal de
end normal order|fim ordem normal
subject to|sujeito a
with respect to|em relação a
is set to|é fixado em
acts on|age sobre
is acted on by|sob a ação de
empty-set sign|sinal de conjunto vazio
double tilde|til duplo
is compactly contained in|está contido compactamente em
`,
};
