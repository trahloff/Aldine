/**
 * What papers in German, French, Spanish, Italian, Portuguese, Russian, Polish
 * and Dutch speak of: the reasons of evidence.js, by words that mean nothing
 * else. Beginnings of words, whatever their ending; `.` ends one.
 */
const E = String.raw`\p{L}*\s+`;
const MORPHISM = '(?:homo|iso|auto|endo|diffeo|homeo|homöo|homéo|difeo|dyfeo|omo|omeo|izo|гомо|изо|авто|эндо|диффео|гомео)?(?:morphism|morfi[sz]m|морфизм)';
const STEMS = {
  composes: [MORPHISM, 'fun[kc]tor|foncteur|funtor|функтор', 'komposition|composition|composici|composizion|composiç|композици|kompozycj|compositie', `(?:verkettung|hintereinanderausführung)${E}(?:der|von|zweier)`,
    'fonctions? composée|funci(?:ón|ones) compuesta|funzion[ei] compost|funç(?:ão|ões) composta|samengestelde functie', `суперпозици${E}(?:функци|отображени|оператор)`, `złożeni${E}(?:funkcji|odwzorowań|przekształceń|operatorów)`, 'samenstelling van (?:de )?(?:functie|afbeelding|operator)'],
  maps: ['abbildung|funktion|operator|transformation|permutation|fonction|application|opérateur|funci[oó]n|aplicaci|operador|funzion|applicazion|trasformazion|permutazion|funç|aplicaç|transformaç|permutaç|функци|отображени|оператор|преобразовани|funkcj|odwzorowani|przekształceni|functie|afbeelding|permutatie|transformatie'],
  isOrthogonal: ['orthogona|orthonorm|ortogona|ortonorm|ортогонал|ортонорм', 'senkrecht|perpendi[ck]|перпендикуляр|prostopad|loodrecht'],
  // of chance: "linear unabhängig", "zeitunabhängig" and the independent variables of a function are none
  isIndependent: ['(?:stochastisch|statistisch|bedingt|paarweise|identisch verteilt und|voneinander) unabhängig|unabhängige[nrs]? (?:und identisch verteilt|zufall|ereignis|stichprob|beobachtung)|(?:un)?bedingte[nr]? unabhängigkeit|stochastische[nr]? unabhängigkeit',
    '(?:aléatoires?|gaussiennes?|événements?|évènements?) (?:sont )?(?:mutuellement |deux à deux )?indépendant|(?:conditionnellement|stochastiquement|statistiquement|mutuellement) indépendant|indépendant(?:e?s)? et identiquement|indépendance (?:conditionnelle|stochastique|statistique)',
    '(?:aleatori[oa]s?|aleatóri[oa]s?|gaussianas?|sucesos|eventos) (?:son |são )?(?:mutuamente )?independ(?:i)?ente|(?:condicionalmente|estadísticamente|estatisticamente|estocásticamente|mutuamente) independ(?:i)?ente|independ(?:i)?entes [ey] id[eé]nticamente|independ[eê]ncia (?:condicional|estadística|estatística|estocástica)',
    '(?:casuali|aleatorie?|gaussiane|eventi) (?:sono )?(?:mutuamente )?indipendent|(?:condizionatamente|condizionalmente|stocasticamente|statisticamente|mutuamente) indipendent|indipendenti e identicamente|indipendenza (?:condizion|stocastic|statistic)', 'независим|niezależn|onafhankelijk'],
  isRandom: ['zufalls|wahrscheinlichkeit|stochasti|stochasty|aléatoire|probabilit|probabilidad|aleatori|aleatóri|estoc[aá]stic|вероятност|стохастич|prawdopodobieńst|toevals|kansverdeling|waarschijnlijkheid', 'variabil[ei] casual', `случайн${E}(?:величин|процесс|вектор|блуждани|событи)`, `zmienn${E}losow`],
  sumsSurely: ['direkte summ|direkten summ|sommes? directe|sumas? directa|somm[ae] dirett|somas? dir[e]c?ta|directe som|sum[aęy] prost', `прям${E}сумм`,
    '(?:vektor|hilbert|banach|unter|teil)r[aä]um|(?:vector|hilbert|banach|deel)ruimte', 'espaces? vectoriel|espaces? de (?:hilbert|banach)|sous-espace|fibrés? vectoriel', 'espacios? vectorial|espacios? de (?:hilbert|banach)|subespaci', 'spazi?o? vettorial|spazi?o? di (?:hilbert|banach)|sottospazi',
    'espaços? ve[c]?toria|espaços? de (?:hilbert|banach)|subespaço', `векторн${E}пространств|подпространств|гильбертов|банахов`, `przestrze${E}(?:wektorow|liniow|hilberta|banacha)|podprzestrze`,
    '[ck]ohomolog|coomolog|когомолог', `lie-algebr|algèbres? de lie.|álgebras? de lie.|algebr[ae] di lie.|алгебр${E}ли.|algebr${E}liego`],
  xors: ['exklusive[sn]? oder|ou exclusif|o exclusiv[oa].|o esclusivo|ou exclusivo|исключающ[а-я]* или|alternatyw[a-z]* (?:wykluczając|rozłączn)|exclusieve of', `сложени${E}по модулю (?:2|два)`],
  multipliesTensors: ['tensor|tenseur|tensori|тензор', '[kк]rone[ck]ker|кронекер', 'qubit|quanten|quantique|cuántic|quantistic|quântic|квантов|kwantow|kwantum', 'produktmaß|mesures? produit|medidas? producto|misur[ae] prodotto|medidas? produto|produktmaat'],
  isEquivalence: ['äquivalenz(?:relation|klasse)|(?:relation|classe)s? d[’\']équivalence|(?:relaci[oó]n(?:es)?|clases?) de equivalencia|(?:relazion[ei]|class[ei]) di equivalenza|(?:relaç(?:ão|ões)|classes?) de equivalência|equivalentie(?:relatie|klasse)', `(?:отношени|класс)${E}эквивалентност`, `(?:relacj|klas)${E}(?:równoważności|abstrakcji)`],
  isAsymptoticallyEquivalent: ['asymptotisch (?:äquivalent|gleich|equivalent|gelijk)|asymptotiquement équivalent|asint[oó]ticamente equivalent|assintoticamente equivalent|асимптотически (?:эквивалентн|равн)|asymptotycznie równ'],
  isSimilar: ['ähnliche[rn]? (?:matri|dreieck)|(?:matrices?|triangles?) semblable|(?:matri(?:z|ces)|triángulos?) semejante|(?:matric[ei]|triangol[io]) simil|(?:matriz(?:es)?|triângulos?) semelhante|gelijkvormig', `подобн${E}(?:матриц|треугольник)`, `(?:macierz|trójkąt)${E}podobn|podobn${E}(?:macierz|trójkąt)`],
  ranks: ['präferenzrelation|relations? de préférence|relaci[oó]n(?:es)? de preferencia|relazion[ei] di preferenza|relaç(?:ão|ões) de preferência|voorkeursrelatie', `отношени${E}предпочтени`, `relacj${E}preferencji`],
  orders: ['halbordnung|ordnungsrelation|teilweise geordnet|(?:positiv|negativ) (?:semi)?definit', 'ordres? partiel|relations? d[’\']ordre|(?:semi-?)?définie?s? positi', '[oó]rden(?:es)? parcial|relaci[oó]n(?:es)? de orden.|(?:semi)?definid[ao]s? positiv', 'ordin[ei] parzial|relazion[ei] d[’\']ordine|(?:semi)?definit[aeio] positiv',
    'orde(?:m|ns) parcia|relaç(?:ão|ões) de ordem', `частичн${E}поряд|(?:положительно|неотрицательно) (?:полу)?определ`, `częściow${E}porząd|dodatnio (?:pół)?określon`, 'partiële orde|positief (?:semi-?)?definiet'],
  isParallel: ['parall[eèé]l|paralel|параллельн|równoległ|evenwijdig'],
  hasVectors: ['ve[ck]t(?:or|eur)|vettor|vetor|wektor|вектор', 'geschwindigkeit|vitesse|velocidad|velocità|скорост|prędkoś|snelheid'],
  partitions: ['partition(?:en)? (?:von|der zahl)|partitions? (?:de|d[’\'])|partici[oó]n(?:es)? de|partizion[ei] d|partiç(?:ão|ões) d|разбиени|partycj|partities? van', '(?:diagramm?[ae]?s?|tableaux?|диаграмм[а-я]*) (?:de |di |van |-)?(?:young|юнга)|young-?(?:diagram|tableau)'],
  derives: ['beweisbar|herleitbar|sequenzenkalkül|démontrable|prouvable|demostrable|dimostrabil|demonstráve|выводим|доказуем|dowodliw|wyprowadzaln|bewijsbaar|afleidbaar', 'axiom|assiom|aksjomat|аксиом'],
  divides: ['teiler|teilt.|diviseur|divisibl|divisib|divisor|делител|делится|dzielnik|podzieln|deler.|deelbaar'],
  isOnCategories: ['homotop|omotop|гомотоп|fun[kc]tor|foncteur|funtor|функтор'],
  hasProductOfEntries: ['(?:hadamard|schur)-?produ[ck]t', 'produit d(?:e|[’\']) ?(?:hadamard|schur)|producto de (?:hadamard|schur)|prodotto di (?:hadamard|schur)|produto de (?:hadamard|schur)', `произведени${E}(?:адамара|шура)`, `iloczyn${E}(?:hadamarda|schura)`, 'elementweise|elementsgewijs|elemento a elemento|élément par élément|поэлементн'],
  hasImaginaryUnit: ['imaginäre[n]? einheit|unité imaginaire|unidad imaginaria|unità immaginaria|unidade imaginária|imaginaire eenheid', `мним${E}единиц`, `jednostk${E}urojon`],
  isDistributed: ['(?:normal|gleich|identisch |exponential|binomial|poisson-?)?verteilt.|distribuid|distribué|distribuit|распределен|normaal verdeeld|verdeeld volgens', `(?:suit|suivent|suivant) (?:la |une )?loi.`, `rozkład${E}(?:normaln|jednostajn|prawdopodobieństwa|wykładnicz)`],
};
const WORDS = Object.fromEntries(Object.entries(STEMS).map(([name, stems]) => [name, new RegExp(String.raw`(?<!\p{L})(?:${stems.join('|').replace(/\.(?=\||$)/g, String.raw`(?!\p{L})`).replace(/ /g, String.raw`\s+`)})`, 'iu')]));

/** Whether a text in one of these languages speaks of that. */
const speaksOf = (name, text) => !!WORDS[name]?.test(text.normalize('NFC'));

module.exports = { speaksOf };
