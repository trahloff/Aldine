/**
 * What a person calls the icons of fontawesome and its like: "hot drink" and
 * not "mug hot". An icon that is not here keeps its name, which is a word as a
 * rule: "rocket", "github".
 *
 * A line: the words in English, German, Spanish, French, Italian, Portuguese,
 * then the names of the icons, less "-alt", "-o" and the like.
 */
const TABLE = `
hot drink|heißes Getränk|bebida caliente|boisson chaude|bevanda calda|bebida quente|mug-hot mug-saucer coffee
person|Person|persona|personne|persona|pessoa|user user-circle circle-user user-tie user-large person male
people|Personen|personas|personnes|persone|pessoas|users user-friends user-group people-group users-cog people-arrows
woman|Frau|mujer|femme|donna|mulher|female person-dress
graduate|Person mit Doktorhut|persona graduada|personne diplômée|persona laureata|pessoa formada|user-graduate
doctor|Arzt oder Ärztin|personal médico|médecin|medico|médico|user-md user-doctor
teacher at a board|Lehrkraft an der Tafel|docente ante la pizarra|enseignant au tableau|insegnante alla lavagna|docente no quadro|chalkboard-teacher chalkboard-user
robot|Roboter|robot|robot|robot|robô|robot
gear|Zahnrad|engranaje|engrenage|ingranaggio|engrenagem|cog gear
gears|Zahnräder|engranajes|engrenages|ingranaggi|engrenagens|cogs gears
wrench|Schraubenschlüssel|llave inglesa|clé à molette|chiave inglese|chave inglesa|wrench
tools|Werkzeuge|herramientas|outils|attrezzi|ferramentas|tools screwdriver-wrench toolbox
light bulb|Glühbirne|bombilla|ampoule|lampadina|lâmpada|lightbulb
speech bubble|Sprechblase|bocadillo de diálogo|bulle de dialogue|fumetto|balão de fala|comment comment-dots commenting message
speech bubbles|Sprechblasen|bocadillos de diálogo|bulles de dialogue|fumetti|balões de fala|comments
envelope|E-Mail|correo electrónico|courriel|e-mail|e-mail|envelope envelope-open
globe|Website|sitio web|site web|sito web|site|globe globe-americas globe-europe globe-africa globe-asia earth-americas earth-europe earth-africa earth-asia
phone|Telefon|teléfono|téléphone|telefono|telefone|phone
mobile phone|Handy|teléfono móvil|téléphone portable|cellulare|celular|mobile mobile-screen mobile-button
laptop|Laptop|ordenador portátil|ordinateur portable|computer portatile|computador portátil|laptop laptop-code laptop-file
computer|Computer|ordenador|ordinateur|computer|computador|desktop computer
server|Server|servidor|serveur|server|servidor|server
database|Datenbank|base de datos|base de données|base di dati|banco de dados|database
hard disk|Festplatte|disco duro|disque dur|disco rigido|disco rígido|hdd hard-drive
computer chip|Computerchip|chip|puce électronique|chip|chip|microchip
wireless network|WLAN|red inalámbrica|réseau sans fil|rete senza fili|rede sem fio|wifi
cloud|Wolke|nube|nuage|nuvola|nuvem|cloud
document|Dokument|documento|document|documento|documento|file file-lines file-text file-word file-pdf file-contract file-invoice file-signature
program code|Programmcode|código de programa|code de programme|codice di programma|código de programa|code file-code
command line|Kommandozeile|línea de comandos|ligne de commande|riga di comando|linha de comando|terminal
folder|Ordner|carpeta|dossier|cartella|pasta|folder folder-open
book|Buch|libro|livre|libro|livro|book book-open book-reader book-open-reader
picture|Bild|imagen|image|immagine|imagem|image images picture photo
film|Film|película|film|filmato|filme|film video video-camera
loudspeaker|Lautsprecher|altavoz|haut-parleur|altoparlante|alto-falante|volume-up volume-high bullhorn
magnifying glass|Lupe|lupa|loupe|lente d'ingrandimento|lupa|search magnifying-glass
eye|Auge|ojo|œil|occhio|olho|eye
crossed-out eye|durchgestrichenes Auge|ojo tachado|œil barré|occhio barrato|olho riscado|eye-slash
brain|Gehirn|cerebro|cerveau|cervello|cérebro|brain
lightning|Blitz|rayo|éclair|fulmine|raio|bolt flash bolt-lightning
fire|Feuer|fuego|feu|fuoco|fogo|fire flame
young plant|Setzling|plántula|jeune plante|piantina|muda|seedling
drop of water|Wassertropfen|gota de agua|goutte d'eau|goccia d'acqua|gota de água|tint droplet
house|Haus|casa|maison|casa|casa|home house
building|Gebäude|edificio|bâtiment|edificio|edifício|building city
building with columns|Gebäude mit Säulen|edificio con columnas|bâtiment à colonnes|edificio con colonne|edifício com colunas|university landmark institution bank building-columns
factory|Fabrik|fábrica|usine|fabbrica|fábrica|industry
shopping cart|Einkaufswagen|carrito de compra|chariot|carrello|carrinho de compras|shopping-cart cart-shopping
pair of scales|Waage|balanza|balance|bilancia|balança|balance-scale scale-balanced
judge's hammer|Richterhammer|mazo de juez|marteau de juge|martelletto del giudice|martelo de juiz|gavel legal
lock|Schloss|candado|cadenas|lucchetto|cadeado|lock user-lock
open lock|offenes Schloss|candado abierto|cadenas ouvert|lucchetto aperto|cadeado aberto|unlock lock-open
shield|Schild|escudo|bouclier|scudo|escudo|shield shield-halved shield-virus user-shield
warning sign|Warnzeichen|señal de advertencia|panneau d'avertissement|segnale di avvertimento|sinal de aviso|exclamation-triangle warning triangle-exclamation
exclamation mark|Ausrufezeichen|signo de exclamación|point d'exclamation|punto esclamativo|ponto de exclamação|exclamation exclamation-circle circle-exclamation
question mark|Fragezeichen|signo de interrogación|point d'interrogation|punto interrogativo|ponto de interrogação|question question-circle circle-question
information sign|Infozeichen|signo de información|signe d'information|segno di informazione|sinal de informação|info info-circle circle-info
check mark|Häkchen|marca de verificación|coche|segno di spunta|marca de verificação|check-circle circle-check check-square square-check
prohibition sign|Verbotszeichen|señal de prohibición|panneau d'interdiction|segnale di divieto|sinal de proibição|ban
pencil|Stift|lápiz|crayon|matita|lápis|edit pencil pen pen-to-square pencil-square user-edit user-pen
waste bin|Papierkorb|papelera|corbeille|cestino|lixeira|trash trash-can
clipboard|Klemmbrett|portapapeles|presse-papiers|portablocco|prancheta|clipboard clipboard-list clipboard-check
list|Liste|lista|liste|elenco|lista|list list-ul tasks list-check
numbered list|nummerierte Liste|lista numerada|liste numérotée|elenco numerato|lista numerada|list-ol
calendar|Kalender|calendario|calendrier|calendario|calendário|calendar calendar-days calendar-check
clock|Uhr|reloj|horloge|orologio|relógio|clock history clock-rotate-left
hourglass|Sanduhr|reloj de arena|sablier|clessidra|ampulheta|hourglass hourglass-half hourglass-start hourglass-end
circular arrows|kreisende Pfeile|flechas circulares|flèches circulaires|frecce circolari|setas circulares|sync refresh arrows-rotate rotate redo undo recycle repeat
chart|Diagramm|gráfico|graphique|grafico|gráfico|chart-line line-chart chart-bar bar-chart chart-pie pie-chart chart-area area-chart chart-simple chart-column
network of boxes|verbundene Kästen|cajas conectadas|boîtes reliées|caselle collegate|caixas ligadas|project-diagram diagram-project sitemap network-wired
place marker|Ortsmarke|marcador de lugar|repère de lieu|segnaposto|marcador de lugar|map-marker location-dot location-pin map-pin
puzzle piece|Puzzleteil|pieza de rompecabezas|pièce de puzzle|tessera di puzzle|peça de quebra-cabeça|puzzle-piece
stack of layers|gestapelte Ebenen|capas apiladas|couches empilées|livelli sovrapposti|camadas empilhadas|layer-group
laboratory flask|Laborkolben|matraz|fiole de laboratoire|beuta da laboratorio|frasco de laboratório|flask vial vials
thumb up|Daumen hoch|pulgar hacia arriba|pouce levé|pollice in su|polegar para cima|thumbs-up
thumb down|Daumen runter|pulgar hacia abajo|pouce baissé|pollice in giù|polegar para baixo|thumbs-down
hand|Hand|mano|main|mano|mão|hand hand-paper hand-pointer hand-point-right hand-point-up hand-holding
smiling face|lächelndes Gesicht|cara sonriente|visage souriant|faccina sorridente|rosto sorridente|smile face-smile grin face-grin laugh
sad face|trauriges Gesicht|cara triste|visage triste|faccina triste|rosto triste|frown face-frown sad-tear
graduation cap|Doktorhut|birrete|toque universitaire|tocco accademico|capelo|graduation-cap
paper plane|Papierflieger|avión de papel|avion en papier|aeroplano di carta|avião de papel|paper-plane
funnel|Trichter|embudo|entonnoir|imbuto|funil|filter
cutlery|Besteck|cubiertos|couverts|posate|talheres|utensils
`;

const COLUMNS = ['en', 'de', 'es', 'fr', 'it', 'pt'];
/** Name of an icon -> its words, a list by COLUMNS. */
const BY_NAME = new Map();
/** Its words in English -> the same list. */
const BY_WORDS = new Map();
for (const line of TABLE.trim().split('\n')) {
  const words = line.split('|');
  for (const name of words.pop().split(' ')) BY_NAME.set(name, words);
  BY_WORDS.set(words[0], words);
}
/** What the names of variants of one icon end with. */
const VARIANT = /-(?:alt|o|solid|regular|simple|large)$/;

/** The words for an icon by its name; undefined where nothing better is known. */
const wordsOfIcon = (name) => (BY_NAME.get(name) || BY_NAME.get(name.replace(VARIANT, '')))?.[0];

/** The words of wordsOfIcon in the language `tag`; undefined for others. */
const iconInTongue = (words, tag) => BY_WORDS.get(words)?.[COLUMNS.indexOf(tag.slice(0, 2).toLowerCase())];

module.exports = { wordsOfIcon, iconInTongue };
