/**
 * The names Unicode has for signs that speech.js has no word of ours for, less
 * its "mathematical", "operator" and "-wards": a paper has one of them in a
 * thousand formulas, and by its bare character no screen reader tells it. They
 * are English only: in every other language a formula with one has the name as
 * that of a sign, "Zeichen pitchfork" (tongue.js).
 */
const NAMES = `
‥two dot leader
‰per mille
‱per ten thousand
‶reversed double prime
‷reversed triple prime
‸caret
‼double exclamation mark
‽interrobang
⁀character tie
⁃hyphen bullet
⁄fraction slash
⁅open square bracket with quill
⁆close square bracket with quill
⁇double question mark
⁒commercial minus
⁗quadruple prime
⁘four dot punctuation
⁙five dot punctuation
№numero
℩turned greek small letter iota
⅊property line
↜left wave arrow
↝right wave arrow
↨up down arrow with base
↴right arrow with corner down
↵down arrow with corner left
↸north west arrow to long bar
↹left arrow to bar over right arrow to bar
⇞up arrow with double stroke
⇟down arrow with double stroke
⇤left arrow to bar
⇥right arrow to bar
⇦left white arrow
⇧up white arrow
⇨right white arrow
⇩down white arrow
⇪up white arrow from bar
⇴right arrow with small circle
⇶three right arrows
⇷left arrow with vertical stroke
⇸right arrow with vertical stroke
⇹left right arrow with vertical stroke
⇺left arrow with double vertical stroke
⇻right arrow with double vertical stroke
⇼left right arrow with double vertical stroke
∆increment
∎end of proof
∛cube root
∜fourth root
∶ratio
∺geometric proportion
∻homothetic
∾inverted lazy s
∿sine wave
≝equal to by definition
≞measured by
≟questioned equal to
≣strictly equivalent to
⊌multiset
⊰precedes under relation
⊱succeeds under relation
⊽nor
⊾right angle with arc
⊿right triangle
⋜equal to or less than
⋝equal to or greater than
⋲element of with long horizontal stroke
⋳element of with vertical bar at end of horizontal stroke
⋴small element of with vertical bar at end of horizontal stroke
⋵element of with dot above
⋶element of with overbar
⋷small element of with overbar
⋸element of with underbar
⋹element of with two horizontal strokes
⋺contains with long horizontal stroke
⋻contains with vertical bar at end of horizontal stroke
⋼small contains with vertical bar at end of horizontal stroke
⋽contains with overbar
⋾small contains with overbar
⋿bag membership
⌂house
⌅projective
⌆perspective
⌑square lozenge
⌒arc
⌓segment
⌔sector
⌕telephone recorder
⌗viewdata square
⌘place of interest
⌙turned not
⌠top half integral
⌡bottom half integral
⌨keyboard
⌬benzene ring
⌲conical taper
⌶i-beam
⌿slash bar
⍀backslash bar
⍇boxed left arrow
⍈boxed right arrow
⍉circle backslash
⍊down tack underbar
⍐boxed up arrow
⍑up tack overbar
⍓boxed up caret
⍗boxed down arrow
⍝up shoe jot
⍞quote quad
⍟circle star
⍰boxed question
⍼right angle with down zigzag arrow
⎓direct current symbol form two
⎔hexagon
⎕quad
⎛left parenthesis upper hook
⎜left parenthesis extension
⎝left parenthesis lower hook
⎞right parenthesis upper hook
⎟right parenthesis extension
⎠right parenthesis lower hook
⎡left square bracket upper corner
⎢left square bracket extension
⎣left square bracket lower corner
⎤right square bracket upper corner
⎥right square bracket extension
⎦right square bracket lower corner
⎧left brace upper hook
⎨left brace middle piece
⎩left brace lower hook
⎪brace extension
⎫right brace upper hook
⎬right brace middle piece
⎭right brace lower hook
⎮integral extension
⎯horizontal line extension
⎲summation top
⎳summation bottom
⎴top square bracket
⎵bottom square bracket
⎶bottom square bracket over top square bracket
⎷radical symbol bottom
⎸left vertical box line
⎹right vertical box line
⏎return
⏜top parenthesis
⏝bottom parenthesis
⏞top brace
⏟bottom brace
⏠top tortoise shell bracket
⏡bottom tortoise shell bracket
⏢white trapezium
⏣benzene ring with circle
⏤straightness
⏥flatness
⏧electrical intersection
⏭black right-pointing double triangle with vertical bar
⏮black left-pointing double triangle with vertical bar
▢square with rounded corners
▣square containing black small square
▤square with horizontal fill
▥square with vertical fill
▦square with orthogonal crosshatch fill
▧square with upper left to lower right fill
▨square with upper right to lower left fill
▩square with diagonal crosshatch fill
▬black rectangle
▭rectangle
▮black vertical rectangle
▰black parallelogram
▱parallelogram
►black right-pointing pointer
▻right pointer
◄black left-pointing pointer
◅left pointer
◈diamond containing black small diamond
◉fisheye
◌dotted circle
◍circle with vertical fill
◎bullseye
◐circle with left half black
◑circle with right half black
◒circle with lower half black
◓circle with upper half black
◔circle with upper right quadrant black
◕circle with all but upper left quadrant black
◖left half black circle
◗right half black circle
◘inverse bullet
◙inverse circle
◚upper half inverse circle
◛lower half inverse circle
◜upper left quadrant circular arc
◝upper right quadrant circular arc
◞lower right quadrant circular arc
◟lower left quadrant circular arc
◠upper half circle
◡lower half circle
◢black lower right triangle
◣black lower left triangle
◤black upper left triangle
◥black upper right triangle
◦bullet
◧square with left half black
◨square with right half black
◩square with upper left diagonal half black
◪square with lower right diagonal half black
◬triangle with dot
◭up-pointing triangle with left half black
◮up-pointing triangle with right half black
◰square with upper left quadrant
◱square with lower left quadrant
◲square with lower right quadrant
◳square with upper right quadrant
◴circle with upper left quadrant
◵circle with lower left quadrant
◶circle with lower right quadrant
◷circle with upper right quadrant
◸upper left triangle
◹upper right triangle
◺lower left triangle
◻medium square
◼black medium square
◽medium small square
◾black medium small square
◿lower right triangle
☁cloud
☊ascending node
☋descending node
☌conjunction
☍opposition
☎black telephone
☑ballot box with check
☒ballot box with x
☕hot beverage
☜left pointing index
☝up pointing index
☞right pointing index
☠skull and crossbones
☢radioactive
☣biohazard
☥ankh
☩cross of jerusalem
☯yin yang
☹frowning face
☺smiling face
☻black smiling face
☼sun with rays
♈aries
♉taurus
♊gemini
♋cancer
♌leo
♍virgo
♎libra
♏scorpius
♐sagittarius
♑capricorn
♒aquarius
♓pisces
♩quarter note
♪eighth note
♫beamed eighth notes
♻black universal recycling
♾permanent paper
♿wheelchair
⚀die face-1
⚁die face-2
⚂die face-3
⚃die face-4
⚄die face-5
⚅die face-6
⚆circle with dot right
⚇circle with two dots
⚈black circle with white dot right
⚉black circle with two white dots
⚑black flag
⚒hammer and pick
⚔crossed swords
⚡high voltage
⚢doubled female
⚣doubled male
⚤interlocked female and male
⚥male and female
⚪medium white circle
⚫medium black circle
⚭marriage
⚮divorce
⚲neuter
⚹sextile
⚽soccer ball
⛅sun behind cloud
⛤pentagram
⛰mountain
⛺tent
✁upper blade scissors
✂black scissors
✃lower blade scissors
✄white scissors
✆telephone location
✇tape drive
✈airplane
✉envelope
✌victory hand
✍writing hand
✎lower right pencil
✏pencil
✐upper right pencil
✑white nib
✒black nib
✖heavy multiplication x
✙outlined greek cross
✚heavy greek cross
✛open centre cross
✜heavy open centre cross
✝latin cross
✞shadowed white latin cross
✟outlined latin cross
✢four teardrop spoked asterisk
✣four balloon spoked asterisk
✤heavy four balloon spoked asterisk
✥four club spoked asterisk
✦black four pointed star
✧white four pointed star
✩stress outlined white star
✪circled white star
✫open centre black star
✬black centre white star
✭outlined black star
✮heavy outlined black star
✯pinwheel star
✰shadowed white star
✲open centre asterisk
✳eight spoked asterisk
✴eight pointed black star
✵eight pointed pinwheel star
✷eight pointed rectilinear black star
✸heavy eight pointed rectilinear black star
✹twelve pointed black star
✺sixteen pointed asterisk
✻teardrop spoked asterisk
✼open centre teardrop spoked asterisk
✽heavy teardrop spoked asterisk
✾six petalled black and white florette
✿black florette
❀white florette
❁eight petalled outlined black florette
❂circled open centre eight pointed star
❃heavy teardrop spoked pinwheel asterisk
❄snowflake
❅tight trifoliate snowflake
❆heavy chevron snowflake
❇sparkle
❈heavy sparkle
❉balloon spoked asterisk
❊eight teardrop spoked propeller asterisk
❋heavy eight teardrop spoked propeller asterisk
❍shadowed white circle
❏lower right drop-shadowed white square
❐upper right drop-shadowed white square
❑lower right shadowed white square
❒upper right shadowed white square
❖black diamond minus white x
❘light vertical bar
❙medium vertical bar
❚heavy vertical bar
➛drafting point right arrow
➠heavy dashed triangle-headed right arrow
➥heavy black curved down and right arrow
➦heavy black curved up and right arrow
➧squat black right arrow
➲circled heavy white right arrow
⟀three dimensional angle
⟁white triangle containing small white triangle
⟃open subset
⟄open superset
⟈reverse solidus preceding subset
⟉superset preceding solidus
⟌long division
⟒element of opening up
⟓lower right corner with dot
⟔upper left corner with dot
⟕left outer join
⟖right outer join
⟗full outer join
⟘large up tack
⟙large down tack
⟚left and right double turnstile
⟛left and right tack
⟝long right tack
⟞long left tack
⟟up tack with circle above
⟠lozenge divided by horizontal rule
⟡white concave-sided diamond
⟢white concave-sided diamond with left tick
⟣white concave-sided diamond with right tick
⟤white square with left tick
⟥white square with right tick
⟬open double tortoise shell bracket
⟭close double tortoise shell bracket
⟰up quadruple arrow
⟱down quadruple arrow
⟴right arrow with circled plus
⤀right two-headed arrow with vertical stroke
⤁right two-headed arrow with double vertical stroke
⤂left double arrow with vertical stroke
⤃right double arrow with vertical stroke
⤄left right double arrow with vertical stroke
⤅right two-headed arrow from bar
⤈down arrow with horizontal stroke
⤉up arrow with horizontal stroke
⤌left double dash arrow
⤍right double dash arrow
⤐right two-headed triple dash arrow
⤑right arrow with dotted stem
⤒up arrow to bar
⤓down arrow to bar
⤔right arrow with tail with vertical stroke
⤕right arrow with tail with double vertical stroke
⤖right two-headed arrow with tail
⤗right two-headed arrow with tail with vertical stroke
⤘right two-headed arrow with tail with double vertical stroke
⤙left arrow-tail
⤚right arrow-tail
⤛left double arrow-tail
⤜right double arrow-tail
⤝left arrow to black diamond
⤞right arrow to black diamond
⤟left arrow from bar to black diamond
⤠right arrow from bar to black diamond
⤧north west arrow and north east arrow
⤨north east arrow and south east arrow
⤩south east arrow and south west arrow
⤪south west arrow and north west arrow
⤫rising diagonal crossing falling diagonal
⤬falling diagonal crossing rising diagonal
⤭south east arrow crossing north east arrow
⤮north east arrow crossing south east arrow
⤯falling diagonal crossing north east arrow
⤰rising diagonal crossing south east arrow
⤱north east arrow crossing north west arrow
⤲north west arrow crossing north east arrow
⤳wave arrow pointing directly right
⤴arrow pointing right then curving up
⤵arrow pointing right then curving down
⤶arrow pointing down then curving left
⤷arrow pointing down then curving right
⤸right-side arc clockwise arrow
⤹left-side arc anticlockwise arrow
⤺top arc anticlockwise arrow
⤻bottom arc anticlockwise arrow
⤼top arc clockwise arrow with minus
⤽top arc anticlockwise arrow with plus
⤾lower right semicircular clockwise arrow
⤿lower left semicircular anticlockwise arrow
⥀anticlockwise closed circle arrow
⥁clockwise closed circle arrow
⥂right arrow above short left arrow
⥃left arrow above short right arrow
⥄short right arrow above left arrow
⥅right arrow with plus below
⥆left arrow with plus below
⥇right arrow through x
⥈left right arrow through small circle
⥉up two-headed arrow from small circle
⥎left barb up right barb up harpoon
⥏up barb right down barb right harpoon
⥐left barb down right barb down harpoon
⥑up barb left down barb left harpoon
⥒left harpoon with barb up to bar
⥓right harpoon with barb up to bar
⥔up harpoon with barb right to bar
⥕down harpoon with barb right to bar
⥖left harpoon with barb down to bar
⥗right harpoon with barb down to bar
⥘up harpoon with barb left to bar
⥙down harpoon with barb left to bar
⥚left harpoon with barb up from bar
⥛right harpoon with barb up from bar
⥜up harpoon with barb right from bar
⥝down harpoon with barb right from bar
⥞left harpoon with barb down from bar
⥟right harpoon with barb down from bar
⥠up harpoon with barb left from bar
⥡down harpoon with barb left from bar
⥦left harpoon with barb up above right harpoon with barb up
⥧left harpoon with barb down above right harpoon with barb down
⥨right harpoon with barb up above left harpoon with barb up
⥩right harpoon with barb down above left harpoon with barb down
⥪left harpoon with barb up above long dash
⥫left harpoon with barb down below long dash
⥬right harpoon with barb up above long dash
⥭right harpoon with barb down below long dash
⥰right double arrow with rounded head
⥱equals sign above right arrow
⥲tilde above right arrow
⥳left arrow above tilde
⥴right arrow above tilde
⥵right arrow above almost equal to
⥶less than above left arrow
⥷left arrow through less than
⥸greater than above right arrow
⥹subset above right arrow
⥺left arrow through subset
⥻superset above left arrow
⥾up fish tail
⥿down fish tail
⦁spot
⦂type colon
⦋open square bracket with underbar
⦌close square bracket with underbar
⦍open square bracket with tick in top corner
⦎close square bracket with tick in bottom corner
⦏open square bracket with tick in bottom corner
⦐close square bracket with tick in top corner
⦑open angle bracket with dot
⦒close angle bracket with dot
⦓open arc less than bracket
⦔close arc greater than bracket
⦕double open arc greater than bracket
⦖double close arc less than bracket
⦗open black tortoise shell bracket
⦘close black tortoise shell bracket
⦙dotted fence
⦚vertical zigzag line
⦛measured angle opening left
⦜right angle variant with square
⦝measured right angle with dot
⦞angle with s inside
⦟acute angle
⦠spherical angle opening left
⦡spherical angle opening up
⦢turned angle
⦣reversed angle
⦤angle with underbar
⦥reversed angle with underbar
⦦oblique angle opening up
⦧oblique angle opening down
⦨measured angle with open arm ending in arrow pointing up and right
⦩measured angle with open arm ending in arrow pointing up and left
⦪measured angle with open arm ending in arrow pointing down and right
⦫measured angle with open arm ending in arrow pointing down and left
⦬measured angle with open arm ending in arrow pointing right and up
⦭measured angle with open arm ending in arrow pointing left and up
⦮measured angle with open arm ending in arrow pointing right and down
⦯measured angle with open arm ending in arrow pointing left and down
⦰reversed empty set
⦱empty set with overbar
⦲empty set with small circle above
⦳empty set with right arrow above
⦴empty set with left arrow above
⦷circled parallel
⦹circled perpendicular
⦺circle divided by horizontal bar and top half divided by vertical bar
⦻circle with superimposed x
⦼circled anticlockwise-rotated division
⦽up arrow through circle
⦾circled white bullet
⦿circled bullet
⧂circle with small circle to the right
⧃circle with two horizontal strokes to the right
⧉two joined squares
⧊triangle with dot above
⧋triangle with underbar
⧌s in triangle
⧍triangle with serifs at bottom
⧎right triangle above left triangle
⧏left triangle beside vertical bar
⧐vertical bar beside right triangle
⧑bowtie with left half black
⧒bowtie with right half black
⧓black bowtie
⧔times with left half black
⧕times with right half black
⧖white hourglass
⧗black hourglass
⧘open wiggly fence
⧙close wiggly fence
⧚open double wiggly fence
⧛close double wiggly fence
⧜incomplete infinity
⧝tie over infinity
⧞infinity negated with vertical bar
⧠square with contoured outline
⧡increases as
⧣equals sign and slanted parallel
⧤equals sign and slanted parallel with tilde above
⧥identical to and slanted parallel
⧦gleich stark
⧧thermodynamic
⧨down-pointing triangle with left half black
⧩down-pointing triangle with right half black
⧪black diamond with down arrow
⧬white circle with down arrow
⧭black circle with down arrow
⧮error-barred white square
⧯error-barred black square
⧰error-barred white diamond
⧱error-barred black diamond
⧲error-barred white circle
⧳error-barred black circle
⧴rule-delayed
⧵reverse solidus
⧶solidus with overbar
⧷reverse solidus with horizontal stroke
⧺double plus
⧻triple plus
⧼open curved angle bracket
⧽close curved angle bracket
⧾tiny
⧿miny
⨒line integration with rectangular path around pole
⨓line integration with semicircular path around pole
⨔line integration not including the pole
⨕integral around a point
⨗integral with left arrow with hook
⨞large left triangle
⨟schema composition
⨠schema piping
⨡schema projection
⨢plus sign with small circle above
⨣plus sign with circumflex accent above
⨤plus sign with tilde above
⨥plus sign with dot below
⨦plus sign with tilde below
⨧plus sign with subscript two
⨨plus sign with black triangle
⨩minus sign with comma above
⨫minus sign with falling dots
⨬minus sign with rising dots
⨭plus sign in left half circle
⨮plus sign in right half circle
⨯vector or cross product
⨱times sign with underbar
⨲semidirect product with bottom closed
⨳smash product
⨴times sign in left half circle
⨵times sign in right half circle
⨶circled times sign with circumflex accent
⨷times sign in double circle
⨹plus sign in triangle
⨺minus sign in triangle
⨻times sign in triangle
⩁union with minus
⩂union with overbar
⩃intersection with overbar
⩄intersection with logical and
⩅union with logical or
⩆union above intersection
⩇intersection above union
⩈union above bar above intersection
⩉intersection above bar above union
⩊union beside and joined with union
⩋intersection beside and joined with intersection
⩌closed union with serifs
⩍closed intersection with serifs
⩐closed union with serifs and smash product
⩑logical and with dot above
⩒logical or with dot above
⩗sloping large or
⩘sloping large and
⩙logical or overlapping logical and
⩚logical and with middle stem
⩛logical or with middle stem
⩜logical and with horizontal dash
⩝logical or with horizontal dash
⩟logical and with underbar
⩠logical and with double underbar
⩡small vee with underbar
⩢logical or with double overbar
⩣logical or with double underbar
⩤domain antirestriction
⩥range antirestriction
⩧identical with dot above
⩨triple horizontal bar with double vertical stroke
⩩triple horizontal bar with triple vertical stroke
⩪tilde with dot above
⩫tilde with rising dots
⩬similar minus similar
⩭congruent with dot above
⩮equals with asterisk
⩯almost equal to with circumflex accent
⩰approximately equal or equal to
⩱equals sign above plus
⩲plus sign above equals
⩳equals sign above tilde
⩵two consecutive equals signs
⩶three consecutive equals signs
⩷equals sign with two dots above and two dots below
⩸equivalent with four dots above
⩹less than with circle inside
⩺greater than with circle inside
⩻less than with question mark above
⩼greater than with question mark above
⪁less than or slanted equal to with dot above
⪂greater than or slanted equal to with dot above
⪃less than or slanted equal to with dot above right
⪄greater than or slanted equal to with dot above left
⪍less than above similar or equal
⪎greater than above similar or equal
⪏less than above similar above greater than
⪐greater than above similar above less than
⪑less than above greater than above double-line equal
⪒greater than above less than above double-line equal
⪓less than above slanted equal above greater than above slanted equal
⪔greater than above slanted equal above less than above slanted equal
⪗slanted equal to or less than with dot inside
⪘slanted equal to or greater than with dot inside
⪙double-line equal to or less than
⪚double-line equal to or greater than
⪛double-line slanted equal to or less than
⪜double-line slanted equal to or greater than
⪝similar or less than
⪞similar or greater than
⪟similar above less than above equals
⪠similar above greater than above equals
⪡double nested less than
⪢double nested greater than
⪣double nested less than with underbar
⪤greater than overlapping less than
⪥greater than beside less than
⪦less than closed by curve
⪧greater than closed by curve
⪨less than closed by curve above slanted equal
⪩greater than closed by curve above slanted equal
⪪smaller than
⪫larger than
⪬smaller than or equal to
⪭larger than or equal to
⪮equals, with a bump above
⪻double precedes
⪼double succeeds
⪽subset with dot
⪾superset with dot
⪿subset with plus sign below
⫀superset with plus sign below
⫁subset with times sign below
⫂superset with times sign below
⫃subset of or equal to with dot above
⫄superset of or equal to with dot above
⫇subset of above tilde
⫈superset of above tilde
⫉subset of above almost equal to
⫊superset of above almost equal to
⫍square left open box
⫎square right open box
⫏closed subset
⫐closed superset
⫑closed subset or equal to
⫒closed superset or equal to
⫓subset above superset
⫔superset above subset
⫕subset above subset
⫖superset above superset
⫗superset beside subset
⫘superset beside and joined by dash with subset
⫙element of opening down
⫚pitchfork with tee top
⫛transversal intersection
⫞short left tack
⫟short down tack
⫠short up tack
⫡perpendicular with s
⫢vertical bar triple right turnstile
⫦long dash from left member of double vertical
⫧short down tack with overbar
⫨short up tack with underbar
⫩short up tack above short down tack
⫬double stroke not
⫭reversed double stroke not
⫮does not divide with reversed negation slash
⫯vertical line with circle above
⫰vertical line with circle below
⫱down tack with circle below
⫲parallel with horizontal stroke
⫳parallel with tilde
⫵triple vertical bar with horizontal stroke
⫶triple colon
⫷triple nested less than
⫸triple nested greater than
⫹double-line slanted less than or equal to
⫺double-line slanted greater than or equal to
⫻triple solidus binary relation
⫿white vertical bar
⬒square with top half black
⬓square with bottom half black
⬔square with upper right diagonal half black
⬕square with lower left diagonal half black
⬖diamond with left half black
⬗diamond with right half black
⬘diamond with top half black
⬙diamond with bottom half black
⬚dotted square
⬛black large square
⬜large square
⬞very small square
⬟black pentagon
⬠pentagon
⬡hexagon
⬢black hexagon
⬣horizontal black hexagon
⬥black medium diamond
⬦medium diamond
⬧black medium lozenge
⬨medium lozenge
⬩black small diamond
⬪black small lozenge
⬫small lozenge
⬮black vertical ellipse
⬯vertical ellipse
⬰left arrow with small circle
⬱three left arrows
⬲left arrow with circled plus
⬳long left squiggle arrow
⬴left two-headed arrow with vertical stroke
⬵left two-headed arrow with double vertical stroke
⬶left two-headed arrow from bar
⬷left two-headed triple dash arrow
⬸left arrow with dotted stem
⬹left arrow with tail with vertical stroke
⬺left arrow with tail with double vertical stroke
⬻left two-headed arrow with tail
⬼left two-headed arrow with tail with vertical stroke
⬽left two-headed arrow with tail with double vertical stroke
⬾left arrow through x
⬿wave arrow pointing directly left
⭀equals sign above left arrow
⭁reverse tilde above left arrow
⭂left arrow above reverse almost equal to
⭃right arrow through greater than
⭄right arrow through superset
⭅left quadruple arrow
⭆right quadruple arrow
⭇reverse tilde above right arrow
⭈right arrow above reverse almost equal to
⭉tilde above left arrow
⭊left arrow above almost equal to
⭋left arrow above reverse tilde
⭌right arrow above reverse tilde
⭐medium star
⭑black small star
⭒small star
⭓black right-pointing pentagon
⭔right-pointing pentagon
⯃horizontal black octagon
Ϝcapital digamma
Ͱcapital heta
ͱheta
Ϙcapital qoppa
ϙqoppa
Ϡcapital sampi
ϡsampi
Ϛcapital stigma
ϛstigma
Ͳcapital archaic sampi
ͳarchaic sampi
Ɛopen E
⃟enclosing diamond
⃞enclosing square
⃤enclosing triangle
⃒vertical line
⃐left harpoon above
⃑right harpoon above
⃖left arrow above
〰zigzag line
〒postal mark
⅃reversed capital L
⅂turned capital L
`;

let names;
const namesOfSigns = () => (names ??= new Map(NAMES.trim().split('\n').map((line) => { const [first] = line; return [first, line.slice(first.length)]; })));
/** The name of the sign `c`, or undefined. */
const nameOfSign = (c) => namesOfSigns().get(c);

module.exports = { nameOfSign, namesOfSigns };
