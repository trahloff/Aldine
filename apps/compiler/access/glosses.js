/**
 * What the rules on formulas ask a paper for is asked in English: whether it
 * speaks of a transpose, of vector bundles, of weak limits. Here each of these
 * is a word of German, French, Spanish, Portuguese and Italian, and the English
 * one goes beside the paper's own words. Beginnings of words, whatever their
 * ending; `.` ends one. A word that means other things as well stands with its
 * neighbour: "réseau" is a network, "corps" a body, "genre" a kind.
 */
const TERMS = {
  'scales as': 'se comportent? comme|(?:dé)?cro[iî]t comme|se comportan? como|crecen? como|decaen? como|crescem? como|decaem? como|si comportano? come|decade come|verh[aä]lt(?:en)? sich wie|wächst wie|skaliert (?:wie|mit)',
  'of the order of': 'de l[’\']ordre de|del orden de|da ordem de|dell[’\']ordine di|(?:in|von) der größenordnung',
  'order of magnitude': 'ordres? de grandeur|orden(?:es)? de magnitud|orde(?:m|ns) de (?:grandeza|magnitude)|ordin[ei] di grandezza|größenordnung',
  'power law': 'lois? de puissance|ley(?:es)? de potencia|leis? de potência|legg[ei] di potenza|potenzgesetz',
  'asymptotically equivalent': 'asymptotiquement (?:équivalent|éga)|asint[oó]ticamente (?:equivalent|igual)|assintoticamente (?:equivalent|igua)|asymptotisch (?:äquivalent|gleich)',
  'asymptotic expansion': '(?:développement|comportement)s? asymptotique|(?:desarrollo|comportamiento)s? asintótic|(?:expans(?:ão|ões)|comportamentos?) assintótic|(?:svilupp|comportament)[oi] asintotic|asymptotische[nrs]? (?:entwicklung|verhalten)|asymptotik',
  temperature: 'températur|temperatur', electrons: 'électrons?.|electr[oó]n(?:es)?.|elétron|elettron[ei].|elektron(?:en)?.', photons: 'photon|fot[oóô]n', galaxies: 'galaxie|galaxia|galáxia|galassi',
  'magnetic field': 'champs? magnétique|campos? magnétic|camp[oi] magnetic|magnetfeld|magnetische[ns]? feld',
  orthogonal: 'orthogona|ortogona|senkrecht|perpendi[ck]',
  'least element': 'plus petit élément|(?:elemento mínimo|menor elemento|mínimo elemento)|(?:elemento minimo|minimo elemento)|kleinste[sn]? element',
  'propositional logic': '(?:logique|calcul) propositionnel|(?:lógica|cálculo) proposicional|(?:logica|calcolo) proposizional|aussagenlogik',
  'a lattice': 'treillis.|ret[ií]cul(?:o|os|ado|ados).|reticol[oi].|gitter.|verbandstheor|réseaux? (?:euclidien|unimodulaire|entier|de ℤ)',
  'parallel composition': 'compositions? parallèle|composici[oó]n(?:es)? paralela|composiç(?:ão|ões) paralela|composizion[ei] parallel|parallelkomposition',
  'natural deduction': 'déduction naturelle|deducción natural|dedução natural|deduzione natural|natürliche[ns]? schließen',
  'an implication': 'implication|implicaci[oó]n|implicaç|implicazion|implikation',
  'relational database': 'bases? de données|bases? de datos|bancos? de dados|bas[ei] di dati|datenbank',
  'natural join': 'jointure|junç(?:ão|ões) natura|reuni[oó]n natural',
  'Lie algebra': 'algèbres? de lie.|álgebras? de lie.|algebr[ae] di lie.|lie-?algebr', 'Lie group': 'groupes? de lie.|grupos? de lie.|grupp[oi] di lie.|lie-?grupp',
  isomorphism: 'isomorph|isomorf', homeomorphism: 'homéomorph|homeomorf|homöomorph|omeomorf', diffeomorphism: 'difféomorph|difeomorf|diffeomorf|diffeomorph', homomorphism: 'homomorf|omomorf|homomorph', morphism: 'morfism|morphisme', quasiisomorphism: 'quasi-?isomorf',
  homotopy: 'homotop|omotop', homology: 'homolog(?:ie|ía|ia).|omologia', cohomology: 'cohomolog|coomolog|kohomolog',
  'disjoint union': '(?:ré)?unions? disjointe|uni(?:ón|ones) disjunta|uni(?:ão|ões) disjunta|union[ei] disgiunt|disjunkte[nr]? vereinigung',
  'pairwise disjoint': 'deux à deux disjoint|disjointe?s deux à deux|disjunt[oa]s (?:dos a dos|dois a dois|duas a duas|por pares)|a due a due disgiunt|paarweise disjunkt',
  disjoint: 'disjoint|disjunt|disgiunt|disjunkt', partition: 'partici[oó]n(?:es)?.|partiç(?:ão|ões).|partizion|partition',
  multiset: 'multi-?ensemble|multiconjunto|multinsiem|multi-?insiem|multimenge',
  'lambda calculus': '(?:lambda|λ)-?calcul|cálculo[- ](?:lambda|λ)|(?:lambda|λ)-?calcolo|(?:lambda|λ)-?kalkül', rewriting: 'réécriture|reescritura|reescrita|riscrittura|termersetzung',
  surjective: 'surjecti|sobreyectiv|suprayectiv|sobrejetiv|suriettiv|surjektiv', epimorphism: 'épimorph|epimorf|epimorph', quotient: 'quotient|cocientes?.|quocientes?.|quozient',
  'up to a constant': 'à (?:une|des) constantes? (?:multiplicatives? )?près|salvo (?:una )?constante|a menos de (?:uma )?constante|a meno di (?:una )?costante|bis auf eine(?:n)? konstante',
  'linear logic': 'logique linéaire|lógica linea[lr]|logica lineare|lineare[nr]? logik',
  'converges in distribution': '(?:converg\\p{L}*|limite) en loi.|converg\\p{L}* en (?:ley|distribución).|converg\\p{L}* em (?:lei|distribuição).|converg\\p{L}* in (?:legge|distribuzione).|konvergi?e?r?e?n?[tz] in verteilung|verteilungskonvergenz',
  'converges weakly': 'converg\\p{L}* faible|converg\\p{L}* débil|converg\\p{L}* frac|converg\\p{L}* debol|konvergi\\p{L}* schwach|schwache[nr]? konvergenz|faiblement converg',
  'conditional distribution': '(?:lois?|probabilités?|densités?) conditionnelle|(?:distribuci[oó]n|probabilidad|densidad)(?:es)? condiciona|(?:distribuiç(?:ão|ões)|probabilidades?|densidades?) condiciona|(?:distribuzion[ei]|probabilità|densità) condiziona|bedingte[nr]? (?:verteilung|wahrscheinlichkeit|dichte)',
  'a left adjoint': 'adjoints? à (?:gauche|droite)|adjunt[oa]s? (?:por la |a la )?(?:izquierd|derech)|adjunt[oa]s? à (?:esquerda|direita)|aggiunt[oi] (?:sinistr|destr)|(?:links|rechts)adjungiert',
  'the adjoint': '(?:opérateurs?|matrices?|endomorphismes?|représentations?) adjoint|auto-?adjoint|(?:operador(?:es)?|matri(?:z|ces)|endomorfismos?) adjunt|autoadjunt|(?:operator[ei]|matric[ei]|endomorfism[oi]) aggiunt|autoaggiunt|adjungiert',
  pushforward: 'mesures? images?.|medidas? image[nm]|misur[ae] immagin|bildmaß', 'cup product': 'cup-?produi|produits? cup.|productos? cup.|produtos? cup.|prodott[oi] cup.|cup-?produkt', 'cap product': 'cap-?produi|produits? cap.|productos? cap.|produtos? cap.|prodott[oi] cap.|cap-?produkt',
  coproduct: 'coprodui|coproduct|coproduto|coprodott|koprodukt', pushout: 'sommes? amalgamée|sumas? amalgamada|somas? amalgamada|somm[ae] amalgamat',
  functor: 'foncteur|funtor|funktor|fun[ct]?tore', 'derived category': 'catégories? dérivée|categorías? derivada|categorias? derivada|categori[ae] derivat|derivierte[nr]? kategorie',
  category: 'catégories? (?:abélienn|triangulé|monoïdal|additiv|des )|categorías? (?:abelian|triangulad|monoidal|aditiv)|categorias? (?:abelian|triangulad|monoidal|aditiv)|categori[ae] (?:abelian|triangolat|monoidal|additiv)|(?:abelsche|triangulierte|monoidale)[nr]? kategorie|kategorie der',
  'normal subgroup': 'sous-groupes? (?:distingué|normal|normaux)|subgrupos? norma|sottogrupp[oi] normal|normalteiler',
  limit: 'limites?.|límites?.|limit[ei].|grenzwert',
  'equivalence relation': 'relations? d[’\']équivalence|relaci[oó]n(?:es)? de equivalencia|relaç(?:ão|ões) de equivalência|relazion[ei] di equivalenza|äquivalenzrelation', 'equivalence class': 'classes? d[’\']équivalence|clases? de equivalencia|classes? de equivalência|class[ei] di equivalenza|äquivalenzklasse',
  matrix: 'matrices?.|matri(?:z|zes).|matric[ei].|matri(?:x|zen).', vectors: 'vecteur|vector(?:es)?.|vetor(?:es)?.|vettor[ei].|vektor(?:en)?.',
  'partially ordered': 'partiellement ordonné|ordres? partiel|parcialmente ordenad|[oó]rden(?:es)? parcial|orde(?:m|ns) parcia|parzialmente ordinat|ordin[ei] parzial|halbordnung|(?:partiell|teilweise) geordnet', 'a partial order': 'ordres? partiel|[oó]rden(?:es)? parcial|orde(?:m|ns) parcia|ordin[ei] parzial|halbordnung',
  'positive definite': 'définie?s? positi|semi-?définie?s?.|definid[oa]s? positiv|semi-?definid|definit[oaei] positiv|semi-?definit[oaei].|positiv (?:semi-?)?definit',
  preferences: 'préférences? (?:du|des|de l|individuel)|preferencias? (?:del?|individual)|preferências? (?:d[aeo]|individua)|preferenz[ae] (?:de|individual)|präferenz',
  'Lie derivative': 'dérivées? de lie.|derivadas? de lie.|derivat[ae] di lie.|lie-?ableitung',
  'direct sum': 'sommes? directe|sumas? directa|somas? dir[e]c?ta|somm[ae] dirett|direkte[nr]? summe', 'direct summand': 'facteurs? directs?.|sumandos? direct|somandos? diret|addend[oi] dirett|direkte[rn]? summand', 'direct product': 'produits? directs?.|productos? direct|produtos? diret|prodott[oi] dirett|direkte[sn]? produkt',
  'vector space': 'espaces? vectoriel|espacios? vectorial|espaços? vec?toria|spaz[io]{1,2} vettorial|vektorr[aä]um', subspace: 'sous-espaces?.|subespaci|subespaç|sottospaz|(?:unter|teil)r[aä]um', 'Hilbert space': 'espaces? de hilbert|espacios? de hilbert|espaços? de hilbert|spaz[io]{1,2} di hilbert|hilbert-?r[aä]um', 'Banach space': 'espaces? de banach|espacios? de banach|espaços? de banach|spaz[io]{1,2} di banach|banach-?r[aä]um',
  'vector bundle': 'fibrés? vectoriel|fibrados? vectorial|fibrados? vec?toria|fibrat[oi] vettorial|vektorbündel', 'line bundle': 'fibrés? en droites|fibrados? (?:de líneas?|en rectas|en líneas|de linhas?|em retas|linea)|fibrat[oi] (?:in rette|linear)|geradenbündel',
  'abelian group': 'groupes? abélien|grupos? abelian|grupp[oi] abelian|abelsche[nr]? gruppe',
  'free module': 'modules? (?:libre|projecti|injecti|semi-?simple|gradué|à gauche|à droite)|módulos? (?:libre|livre|proyectiv|proje[ct]tiv|projetiv|inyectiv|injetiv|gradua)|modul[oi] (?:liber|proiettiv|iniettiv|semisemplic|graduat)|(?:freie|projektive|injektive|graduierte)[rsn]? modul',
  'irreducible representation': 'représentations? (?:irréductible|linéaire|unitaire)|representaci[oó]n(?:es)? (?:irreducible|lineal|unitaria)|representaç(?:ão|ões) (?:irredutíve|linear|unitária)|rappresentazion[ei] (?:irriducibil|linear|unitari)|(?:irreduzible|unitäre|lineare)[rn]? darstellung',
  tropical: 'tropica|tropisch', 'symmetric difference': 'différences? symétrique|diferencias? simétrica|diferenças? simétrica|differenz[ae] simmetric|symmetrische[nr]? differenz', 'Minkowski sum': 'sommes? de minkowski|sumas? de minkowski|somas? de minkowski|somm[ae] di minkowski|minkowski-?summe',
  'element-wise sum': 'sommes? (?:terme à terme|élément par élément)|sumas? elemento a elemento|somas? elemento a elemento|somm[ae] elemento per elemento|elementweise (?:addition|summe)',
  'element-wise product': 'produits? (?:terme à terme|élément par élément)|(?:producto|multiplicaci[oó]n) elemento a elemento|(?:produto|multiplicação) elemento a elemento|prodott[oi] elemento per elemento|elementweise[nrs]? (?:produkt|multiplikation)', 'Hadamard product': 'produits? d(?:e |[’\'])hadamard|productos? de hadamard|produtos? de hadamard|prodott[oi] di hadamard|hadamard-?produkt',
  concatenation: 'concaténation|concaténé|concatenaci|concatenaç|concatenad|concatenazion|konkatenation|verkettung', 'exclusive or': 'ou exclusif|o exclusiv[oa].|ou exclusivo|o esclusivo|exklusive[sn]? oder',
  ciphertext: 'textes? chiffré|textos? cifrado|test[oi] cifrat|geheimtext|chiffrat.', encryption: 'chiffrement|cifrado.|encriptaci|encriptaç|criptografia|cifratura|verschlüssel',
  'integer partitions': 'partitions? d[’\'](?:un )?entiers?|particion(?:es)? de (?:un )?(?:entero|número)|partições de (?:um )?(?:inteiro|número)|partizioni di (?:un )?(?:inter|numer)|(?:ganz)?zahlpartition', 'Young diagram': '(?:diagrammes?|tableaux?) de young|(?:diagramas?|tablas?|tableros?) de young|diagramm[ai] di young|young-?(?:diagramm|tableau)',
  'typing judgement': 'jugements? de typage|juicios? de tipo|julgamentos? de tipo|giudiz[io]{1,2} di tip|typurteil', 'modal logic': 'logiques? modale|lógicas? moda|logic[ah]e? modal|modallogik',
  'mathematical logic': 'logique (?:du premier ordre|intuitionniste|classique|mathématique)|lógica (?:de primer orden|de primeira ordem|intuicionista|clásica|clássica|matemática)|logica (?:del prim|intuizionista|classica|matematica)|prädikatenlogik|mathematische[nr]? logik',
  predicates: 'prédicat|predicados?.|predicat[oi].|prädikat', conjunction: 'conjonction|conjunci[oó]n|conjunç|congiunzion|konjunktion', disjunction: 'disjonction|disyunci|disjunç|disgiunzion|disjunktion', negation: 'négation|negaci[oó]n|negaç|negazion|negation',
  'primes and prime numbers': 'nombres? premiers?|números? primos?|numer[oi] prim[oi].|primzahl', coprime: 'premiers? entre eux|coprimos?.|prim[oi]s? (?:entre s[ií]|tra loro)|teilerfremd', 'a divisor of': 'diviseur|divisor(?:es)?.|divisor[ei].|teiler', congruence: 'congruence|congruencia|congruência|congruenz|kongruenz', 'modulo n': 'modulo|módulo \\S+.',
  'Cartesian product': 'produits? cartésien|productos? cartesian|produtos? cartesian|prodott[oi] cartesian|kartesische[sn]? produkt',
  'change of measure': 'changements? de (?:mesure|probabilité)|cambios? de medida|mudanças? de medida|cambi(?:ament)?[oi] di misura|maßwechsel', 'equivalent measure': '(?:probabilité|mesure)s? équivalente|medidas? equivalente|misur[ae] equivalent|äquivalente[sn]? (?:martingal)?maß',
  'random graphs': 'graphes? aléatoire|grafos? aleat[oó]ri|graf[oi] (?:casual|aleatori)|zufallsgraph',
  'wave equation': 'équations? des ondes|d[’\']alembertien|ecuaci[oó]n(?:es)? de (?:la )?ondas?.|equaç(?:ão|ões) d[ae]s? ondas?.|equazion[ei] delle onde|wellengleichung', 'a wave': 'ondes?.|ondas?.|welle',
  average: 'moyenne|promedio|valor(?:es)? medio|médias?.|valor(?:es)? médio|valor[ei] medi|mittelwert|durchschnitt',
  'cross product': 'produits? vectoriel|productos? (?:vectorial|cruz)|produtos? vec?toria|prodott[oi] vettorial|(?:kreuz|vektor)produkt', curl: 'rotationnel|rotacional|rotore di|rotation des feld', 'angular momentum': 'moments? (?:cinétique|angulaire)|momentos? angular|moment[oi] angolar|drehimpuls',
  velocity: 'vitesse|velocidad|velocità|geschwindigkeit', displacement: 'déplacement|desplazamiento|deslocamento|spostament|verschiebung',
  orbitals: 'orbitales?.|orbitai|orbital[ei].', 'electron configuration': 'configurations? électronique|configuraci[oó]n(?:es)? electrónica|configuraç(?:ão|ões) eletrônica|configurazion[ei] elettronic|elektronenkonfiguration',
  'the transpose of': 'transposée?s?.|trans?p[uo]e?st[oa]s?.|traspost[oa].|transponiert', 'the real part': 'parties? réelle|partes? real(?:es)?.|parte reale|partes? reais|realteil', 'the imaginary part': 'parties? imaginaire|partes? imaginari|partes? imaginári|parte immaginari|imaginärteil',
  'the identity': '(?:l[’\']|application |matrice |fonction )identité.|(?:la|función|matriz|aplicación) identidad.|(?:a|função|matriz|aplicação) identidade.|(?:l[’\']|funzione |matrice |applicazione )identità.|identität(?:sabbildung|smatrix)?.',
  elliptic: 'elliptique|elíptic|ellittic|elliptisch', 'modular form': 'formes? modulaire|formas? modula|form[ae] modular|modulform', torus: 'tores?.|toros?.|toro.|torus.',
  uncertainty: 'incertitude|incertidumbre|incerteza|incertezz|unsicherheit', metric: 'métrique|métricas?.|metric(?:a|he).|metrik', 'space-time': 'espace-temps|espacio-?tiempo|espaço-?tempo|spazio-?tempo|raumzeit', curvature: 'courbure|curvatura|krümmung',
  'differential forms': 'formes? différentielle|formas? diferencia|form[ae] differenzial|differentialform', 'symplectic form': 'formes? symplectique|formas? simpl[eé]ctica|formas? simplética|form[ae] simplettic|symplektische[nr]? form',
  'exterior power': '(?:algèbre|puissance)s? extérieure|(?:álgebra|potencia)s? exterior|(?:álgebra|potência)s? exterior|(?:algebr[ae]|potenz[ae]) estern|äußere[nr]? (?:algebra|potenz)', 'wedge product': 'produits? extérieurs?.|productos? exterior|produtos? exterior|prodott[oi] estern|(?:äußere[sn]? |dach)produkt', 'exterior derivative': '(?:dérivée|différentielle)s? extérieure|derivadas? exterior|derivat[ae] estern|äußere[nr]? ableitung',
  events: '[ée]v[éè]nements?.|sucesos?.|eventos?.|event[oi].|ereignis', 'absolutely continuous': 'absolument continu|absolutamente cont[ií]nu|assolutamente continu|absolut-? ?stetig',
  'probability measures': 'mesures? (?:de (?:borel|lebesgue|probabilité|radon|haar)|borélienne|finie|positive|signée)|medidas? (?:de (?:borel|lebesgue|probabilidade?|radon|haar)|boreliana|finita|positiva)|misur[ae] (?:di (?:borel|lebesgue|probabilità|radon|haar)|borelian|finit|positiv)|(?:borel|lebesgue|wahrscheinlichkeits|radon|haar)-?maß',
  'chain complex': 'complexes? de cha[iî]nes|complejos? de cadenas|complexos? de cadeias|compless[oi] di catene|kettenkomplex', 'sign changes': 'changements? de signe|cambios? de signo|mudanças? de sinal|cambi(?:ament)?[oi] di segno|vorzeichenwechsel',
  variance: 'variances?.|varianzas?.|variância|varianz[ae]?.', moments: 'moments? (?:d[’\']ordre|centré)|momentos? (?:de orden|de ordem|centra)|moment[oi] (?:di ordine|centra)|(?:zweite|dritte|zentrale)[sn]? moment', timelike: '(?:de )?genre temps|(?:de|di|do) tipo (?:tiempo|tempo)|zeitartig',
  'implied constant': 'constantes? implicite|constantes? implícita|costant[ei] implicit|implizite[n]? konstante', alphabet: 'alphabet|alfabet',
  'field extension': 'extensions? (?:galoisienne|algébrique|séparable|de corps)|extensi(?:ón|ones) (?:de (?:cuerpos|galois)|galoisiana|algebraica|separable)|extens(?:ão|ões) (?:de (?:corpos|galois)|galoisiana|algébrica|separáve)|estension[ei] (?:di (?:campi|galois)|galoisian|algebric|separabil)|körpererweiterung',
  'linearly equivalent': 'linéairement équivalent|linealmente equivalent|linearmente equivalent|linear äquivalent', 'a dual': 'dua(?:l|le|les|ux|li|is).|dualité|dualidad|dualità|dualraum|dualität',
  regression: 'régression|regresión|regressão|regression', 'coefficient of determination': 'coefficients? de détermination|coeficientes? de determinación|coeficientes? de determinação|coefficient[ei] di determinazione|bestimmtheitsmaß',
  'analytification and analytic spaces': 'analytifi|analitific|espaces? analytique|espacios? analític|espaços? analític|spaz[io]{1,2} analitic|analytische[nr]? r[aä]um', topological: 'topologique|topológic|topologic(?:[oai]|he).|topologisch', opposite: '(?:catégorie|algèbre|anneau|groupe) opposée?|(?:categoría|álgebra|anillo|grupo) opuest|(?:categoria|álgebra|anel|grupo) opost|(?:categoria|algebra|anello|gruppo) oppost',
  separable: 'séparable|separáve|separabil|separabel', 'strictly henselian': 'strictement hensél|estrictamente hensel|estritamente hensel|strettamente hensel|strikt hensel', unramified: 'non ramifié|no ramificad|não ramificad|non ramificat|unverzweigt', closure: 'clôture|adhérence|clausuras?.|fechos?.|chiusura|abschluss', torsion: 'torsi[oó]n|torção|torsione',
  algebraic: 'algébrique|algebraic[oa]s?.|algébric|algebric|algebraisch', perfect: 'parfaite?s?.|perfect[oa]s?.|perfeit|perfett|perfekt', rigid: 'rigide|rígid|rigid[oaie].', crystalline: 'cristallin|cristalin|kristallin', semisimple: 'semi-?simple|semisemplic|halbeinfach', holomorphic: 'holomorphe|holomorf|olomorf|holomorph',
  'restricted to': 'eingeschränkt auf|einschränkung(?:en)? (?:von [b-df-xzφψ](?![\\p{L}’\'])|der (?:abbildung|funktion))|(?:la|sa|leur) restriction (?:de [b-df-xzφψ](?![\\p{L}’\'])|de l(?:a |[’\'])(?:fonction|application)|à)|restreinte?s? à|restricci[oó]n(?:es)? (?:de [b-df-xzφψ](?![\\p{L}’\'])|de la (?:función|aplicación)|a )|restringid[oa]s? a|restrizion[ei] (?:di [b-df-xzφψ](?![\\p{L}’\'])|della funzione|dell[’\']applicazione|a )|ristrett[oaei] a|restriç(?:ão|ões) (?:de [b-df-xzφψ](?![\\p{L}’\'])|da (?:função|aplicação)|a )|restrit[oa]s? a',
  'a simple graph': 'graphes?(?!\\p{L}| (?:de|d[’\']une?) (?:la |l[’\'])?(?:fonction|application))|graf(?:os?|i)(?!\\p{L}| (?:de (?:la|una|uma)|da|della|di una) (?:función|aplicación|função|aplicação|funzione|applicazione))|(?:teil|unter|di)graph|graphentheor|(?:gerichtete|endliche|zusammenhängende|vollständige|isomorphe|einfache|zwei)[nrs]? graph', 'a finite group': 'groupes? (?:fini|quotient|libre|symétrique|cyclique|de galois)|grupos? (?:finit|cociente|libre|livre|simétric|cíclic|de galois)|grupp[oi] (?:finit|quozient|liber|simmetric|ciclic|di galois)|(?:endliche|freie|symmetrische|zyklische)[nr]? gruppe|(?:endliche|zyklische|abelsche|diskrete)[nr]? untergruppe|sous-groupes? (?:fini|cyclique|abélien|discret|fermé|de lie)|subgrupos? (?:finit|cíclic|abelian|discret|cerrad|fechad|de lie)|sottogrupp[oi] (?:finit|ciclic|abelian|discret|chius|di lie)',
  'chain complexes': 'complexes? de cha[iî]nes|complexes? différentiel|complejos? de cadenas|complexos? de cadeias|compless[oi] di catene|kettenkomplex', manifolds: 'variétés? (?:différenti|riemann|algébri|compacte|lisse|topolog|complexe|projecti)|variedad(?:es?)? (?:diferenci|riemann|algebraic|algébric|compact|suave|topológic|complej|complexa|pro[yj]e[ct])|varietà (?:differenzi|riemann|algebric|compatt|lisci|topologic|compless|proiettiv)|mannigfaltigkeit',
  modules: '(?:homo)?morphismes? de modules|homomorfismos? de módulos|omomorfism[oi] di moduli|modulhomomorph', algebras: 'algèbres? (?:de (?:hopf|clifford|banach)|associati|commutati|unitaire|unifère)|álgebras? (?:de (?:hopf|clifford|banach)|asociativ|associativ|conmutativ|comutativ|unitári|unitari)|algebr[ae] (?:di (?:hopf|clifford|banach)|associativ|commutativ|unitari)|(?:assoziative|kommutative|unitäre)[nr]? algebr', 'a sheaf': 'faisceaux? (?:coh|quasi|structural|inversible|de (?:modules|groupes|fonctions|cohomologie|faisceaux)|en groupes)|ha(?:z|ces) (?:coherente|estructural|invertible|de (?:módulos|grupos|funciones))|feixes? (?:coerente|estrutural|invertíve|de (?:módulos|grupos|funções))|fascio? (?:coerent|struttural|invertibil|di (?:algebre|moduli|grupp|funzion))|garben?.',
  'topological space': 'espaces? topologique|espacios? topológico|espaços? topológico|spaz[io]{1,2} topologic|topologische[nr]? r[aä]um', 'metric space': 'espaces? métrique|espacios? métrico|espaços? métrico|spaz[io]{1,2} metric|metrische[nr]? r[aä]um',
  'normal order': 'ordre normal|orden normal.|ordem normal.|ordenam(?:i)?ento normal|ordinamento normale|ordine normale|normalordnung|normalgeordnet|normal geordnet', 'multi-index': 'multi-?indice|multi-?índice|multiindex', tangent: 'tangent|tangenci|tangenziale',
};
const WORDS = Object.entries(TERMS).map(([english, stems]) => [english, new RegExp(String.raw`(?<!\p{L})(?:${stems.replace(/\.(?=[|)]|$)/g, String.raw`(?!\p{L})`).replace(/ /g, String.raw`\s+`)})`, 'iu')]);

/** The words by which a name of several letters is known (names.js), each with those it has abroad: whole words, without their accents. */
const OF_NAMES = {
  trace: 'traces?|trazas?|tracos?|tracc[ei]a?|spur', rank: 'rangs?|rangos?|posto|rango|ranghi', adjoint: 'adjointe?s?|adjunt[oa]s?|aggiunt[oaie]|adjungierte?[nrs]?', index: 'indices?|index', induced: 'induite?s?|inducid[oa]s?|induzid[oa]s?|indott[oaie]|induzierte?[nrs]?',
  sign: 'signes?|signos?|sinal|segno|signum|vorzeichen', volume: 'volumen?', support: 'supports?|soportes?|suportes?|support[oi]|trager', diagonal: 'diagonale[ns]?', closure: 'clotures?|adherences?|clausuras?|fecho|chiusura|abschluss', convex: 'convexe?s?|convex[oa]s?|convess[oaie]|konvexe?[nrs]?', hull: 'enveloppes?|envolventes?|envoltoria|inviluppo|hulle', span: 'engendree?s?|generad[oa]s?|gerad[oa]s?|generat[oaie]|aufgespannte?[nrs]?', identity: 'identite|identidade?|identita|identitat',
  intervention: 'interventions?|intervencion(?:es)?|intervencao|interventi?o?|interventionen', causal: 'causa(?:le?|les|ux|is|li)|kausale?[nrs]?', periodic: 'periodiques?|periodic[oahei]+s?|periodische?[nrs]?', cyclic: 'cycliques?|cicl?ic[oahei]+s?|zyklische?[nrs]?', intersection: 'interseccion(?:es)?|interseccao|intersezion[ei]|schnitthomologie', symplectic: 'symplectiques?|simplectic[oa]s?|simplettic[oahei]+|symplektische?[nrs]?', quantum: 'quantiques?|cuantic[oa]s?|quantic[oahei]+s?|quanten\\w*',
  persistent: 'persistante?s?|persistentes?|persistenti?|persistente[nrs]?', persistence: 'persistencia|persistenza|persistenz', graded: 'graduee?s?|graduad[oa]s?|graduat[oaie]|graduierte?[nrs]?', filtration: 'filtraci?on(?:es)?|filtracao|filtrazion[ei]|filtrierung(?:en)?', grassmannian: 'grassmannienne|grassmannian[oa]|grassmannsche?',
  group: 'groupes?|grupos?|grupp[oi]|gruppen?', gauge: 'jauge|eichgruppen?|eichtheorie', algebra: 'algebres?|algebren?', symmetry: 'symetries?|simetrias?|simmetri[ae]|symmetrien?', encryption: 'chiffrement|dechiffrement|cifrado|descifrado|cifratura|verschlusselung|entschlusselung', key: 'cles?|clefs?|claves?|chaves?|chiav[ei]|schlusseln?',
  derived: 'derivee?s?|derivad[oa]s?|derivat[oaie]|derivierte?[nrs]?|abgeleitete?[nrs]?', groupoid: 'groupoides?|grupoides?|gruppoid[ei]?|gruppoiden?', absolutely: 'absolument|absolutamente|assolutamente|absolut|absolutstetige?[nrs]?', counterterm: 'contre-?termes?|contraterminos?|contratermos?|controtermin[ei]|gegenterme?[ns]?', tangent: 'tangente?s?|tangenti|tangentialbundel|tangentialraum',
};
const IS_OF_NAMES = Object.entries(OF_NAMES).map(([english, words]) => [english, new RegExp(`^(?:${words})$`)]);
const ANY_OF_NAMES = new RegExp(`^(?:${Object.values(OF_NAMES).join('|')})$`);
/** Small words that no English text has more often than "the". */
const ABROAD = ['le', 'la', 'de', 'et', 'el', 'es', 'que', 'il', 'di', 'les', 'des', 'une', 'est', 'dans', 'pour', 'avec', 'los', 'las', 'del', 'una', 'para', 'con', 'uma', 'das', 'dos', 'com', 'nao', 'che', 'della', 'per', 'sono', 'nel', 'der', 'die', 'und', 'ist', 'mit', 'von'];

/** Whether a text, by its words (word -> how often), is in another language than English. */
const isAbroad = (words) => ABROAD.reduce((n, w) => n + (words.get(w) || 0), 0) >= (words.get('the') || 0);

/** Whether it has any of these at all. */
const hasWordsAbroad = (words) => ABROAD.some((w) => words.has(w));

/** The words of a text (word -> how often, without accents) and, where it is not in English, the English ones of what names are known by. */
function wordsWithGlosses(words) {
  if (!isAbroad(words)) return words;
  const all = new Map(words);
  for (const [word, n] of words) if (ANY_OF_NAMES.test(word)) for (const [english, is] of IS_OF_NAMES) if (is.test(word)) all.set(english, (all.get(english) || 0) + n);
  return all;
}

/** What a text in one of these languages speaks of, in English, each as a sentence of its own; or ''. */
function glossOf(text) {
  const said = text.normalize('NFC');
  return WORDS.filter(([, is]) => is.test(said)).map(([english]) => `${english}. `).join('');
}

module.exports = { glossOf, hasWordsAbroad, isAbroad, wordsWithGlosses };
