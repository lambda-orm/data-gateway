import { Locale } from './i18n'

/** The texts of the query wizard (QueryWizard) */
export interface WizardMessages {
	wizard: string
	title: string
	startFrom: string
	tablesHint: string
	filter: string
	filterHint: string
	sort: string
	addSort: string
	ascending: string
	descending: string
	sortHint: string
	removeSort: string
	page: string
	pageNumber: string
	pageSize: string
	pageHint: string
	query: string
	cancel: string
	create: string
	update: string
	edited: string
	cantJoin: string
	unread: string
	queryButton: string
	fields: string
	allFields: string
	fieldLabel: string
	fieldsHint: string
	columns: string
	addColumn: string
	removeColumn: string
	columnLabel: string
	columnExpression: string
	columnsHint: string
	badLabel: string
	includeFilterHint: string
	selectHint: string
}

const en: WizardMessages = {
	wizard: 'wizard', title: 'Query wizard', startFrom: 'start from',
	tablesHint: 'Click a table to choose what it reads: its fields, their labels, columns of its own, its filter and its order; + on a table adds its related ones, × takes it out.',
	filter: 'filter', filterHint: 'on p, the {entity} the query starts from: {example}; empty, no filter',
	sort: 'order', addSort: 'add an order', ascending: 'ascending', descending: 'descending', sortHint: 'by the columns of the result; empty, no order', removeSort: 'remove the order',
	page: 'page', pageNumber: 'page', pageSize: 'rows per page', pageHint: 'whole numbers; without rows per page, every row',
	query: 'the query', cancel: 'cancel', create: 'create the query', update: 'update the query',
	edited: 'The query was edited by hand: updating it replaces it.',
	cantJoin: '{entity} can’t join: no table of the wizard has a relation to it',
	unread: 'The wizard can’t show these parts of the query: the query it writes leaves them out.',
	queryButton: 'query', fields: 'fields', allFields: 'all the fields', fieldLabel: 'label', fieldsHint: 'the fields it reads, and the label of each one in the result (empty: its name)',
	columns: 'columns', addColumn: 'add a column', removeColumn: 'remove the column', columnLabel: 'label', columnExpression: 'expression', columnsHint: 'label: an expression on {v}, after its fields',
	badLabel: 'a label is a name (letters, digits and _, not first a digit) no other field or column has', includeFilterHint: 'on {v}, the rows of {entity} it includes: {example}; empty, all of them', selectHint: 'a click on a table of the diagram shows what it reads here'
}

const MESSAGES: Record<Locale, WizardMessages> = {
	en,
	es: {
		wizard: 'asistente', title: 'Asistente de consultas', startFrom: 'partir de',
		tablesHint: 'Hacé clic en una tabla para elegir lo que lee: sus campos, sus etiquetas, columnas propias, su filtro y su orden; el + de una tabla agrega sus relacionadas, la × la saca.',
		filter: 'filtro', filterHint: 'sobre p, la {entity} de la que parte la consulta: {example}; vacío, sin filtro',
		sort: 'orden', addSort: 'agregar un orden', ascending: 'ascendente', descending: 'descendente', sortHint: 'por las columnas del resultado; vacío, sin orden', removeSort: 'quitar el orden',
		page: 'página', pageNumber: 'página', pageSize: 'filas por página', pageHint: 'enteros; sin filas por página, todas las filas',
		query: 'la consulta', cancel: 'cancelar', create: 'crear la consulta', update: 'actualizar la consulta',
		edited: 'La consulta se editó a mano: actualizarla la reemplaza.',
		cantJoin: '{entity} no se puede unir: ninguna tabla del asistente tiene una relación con ella',
		unread: 'El asistente no puede mostrar estas partes de la consulta: la consulta que escribe las deja afuera.',
		queryButton: 'consulta', fields: 'campos', allFields: 'todos los campos', fieldLabel: 'etiqueta', fieldsHint: 'los campos que lee, y la etiqueta de cada uno en el resultado (vacía: su nombre)',
		columns: 'columnas', addColumn: 'agregar una columna', removeColumn: 'quitar la columna', columnLabel: 'etiqueta', columnExpression: 'expresión', columnsHint: 'etiqueta: una expresión sobre {v}, después de sus campos',
		badLabel: 'una etiqueta es un nombre (letras, dígitos y _, sin empezar por un dígito) que no tenga otro campo ni columna', includeFilterHint: 'sobre {v}, las filas de {entity} que incluye: {example}; vacío, todas', selectHint: 'un clic en una tabla del diagrama muestra acá lo que lee'
	},
	pt: {
		wizard: 'assistente', title: 'Assistente de consultas', startFrom: 'partir de',
		tablesHint: 'Clique numa tabela para escolher o que ela lê: os campos, seus rótulos, colunas próprias, o filtro e a ordem; o + de uma tabela adiciona as relacionadas, o × a remove.',
		filter: 'filtro', filterHint: 'sobre p, a {entity} de onde a consulta parte: {example}; vazio, sem filtro',
		sort: 'ordem', addSort: 'adicionar uma ordem', ascending: 'crescente', descending: 'decrescente', sortHint: 'pelas colunas do resultado; vazio, sem ordem', removeSort: 'remover a ordem',
		page: 'página', pageNumber: 'página', pageSize: 'linhas por página', pageHint: 'inteiros; sem linhas por página, todas as linhas',
		query: 'a consulta', cancel: 'cancelar', create: 'criar a consulta', update: 'atualizar a consulta',
		edited: 'A consulta foi editada à mão: atualizá-la a substitui.',
		cantJoin: '{entity} não pode ser unida: nenhuma tabela do assistente tem uma relação com ela',
		unread: 'O assistente não pode mostrar estas partes da consulta: a consulta que ele escreve as deixa de fora.',
		queryButton: 'consulta', fields: 'campos', allFields: 'todos os campos', fieldLabel: 'rótulo', fieldsHint: 'os campos que lê, e o rótulo de cada um no resultado (vazio: seu nome)',
		columns: 'colunas', addColumn: 'adicionar uma coluna', removeColumn: 'remover a coluna', columnLabel: 'rótulo', columnExpression: 'expressão', columnsHint: 'rótulo: uma expressão sobre {v}, depois dos campos',
		badLabel: 'um rótulo é um nome (letras, dígitos e _, sem começar por um dígito) que nenhum outro campo ou coluna tem', includeFilterHint: 'sobre {v}, as linhas de {entity} que inclui: {example}; vazio, todas', selectHint: 'um clique numa tabela do diagrama mostra aqui o que ela lê'
	},
	fr: {
		wizard: 'assistant', title: 'Assistant de requêtes', startFrom: 'partir de',
		tablesHint: 'Cliquez sur une table pour choisir ce qu’elle lit : ses champs, leurs libellés, des colonnes à elle, son filtre et son ordre ; le + d’une table ajoute ses tables liées, le × la retire.',
		filter: 'filtre', filterHint: 'sur p, la {entity} d’où part la requête : {example} ; vide, sans filtre',
		sort: 'ordre', addSort: 'ajouter un ordre', ascending: 'croissant', descending: 'décroissant', sortHint: 'par les colonnes du résultat ; vide, sans ordre', removeSort: 'retirer l’ordre',
		page: 'page', pageNumber: 'page', pageSize: 'lignes par page', pageHint: 'des entiers ; sans lignes par page, toutes les lignes',
		query: 'la requête', cancel: 'annuler', create: 'créer la requête', update: 'mettre à jour la requête',
		edited: 'La requête a été modifiée à la main : la mettre à jour la remplace.',
		cantJoin: '{entity} ne peut pas être jointe : aucune table de l’assistant n’a de relation vers elle',
		unread: 'L’assistant ne peut pas afficher ces parties de la requête : la requête qu’il écrit les laisse de côté.',
		queryButton: 'requête', fields: 'champs', allFields: 'tous les champs', fieldLabel: 'libellé', fieldsHint: 'les champs qu’elle lit, et le libellé de chacun dans le résultat (vide : son nom)',
		columns: 'colonnes', addColumn: 'ajouter une colonne', removeColumn: 'retirer la colonne', columnLabel: 'libellé', columnExpression: 'expression', columnsHint: 'libellé : une expression sur {v}, après ses champs',
		badLabel: 'un libellé est un nom (lettres, chiffres et _, sans commencer par un chiffre) qu’aucun autre champ ni colonne n’a', includeFilterHint: 'sur {v}, les lignes de {entity} qu’elle inclut : {example} ; vide, toutes', selectHint: 'un clic sur une table du diagramme montre ici ce qu’elle lit'
	},
	it: {
		wizard: 'procedura guidata', title: 'Procedura guidata delle query', startFrom: 'partire da',
		tablesHint: 'Fai clic su una tabella per scegliere ciò che legge: i campi, le loro etichette, colonne proprie, il filtro e l’ordine; il + di una tabella aggiunge le correlate, la × la toglie.',
		filter: 'filtro', filterHint: 'su p, la {entity} da cui parte la query: {example}; vuoto, nessun filtro',
		sort: 'ordine', addSort: 'aggiungi un ordine', ascending: 'crescente', descending: 'decrescente', sortHint: 'per le colonne del risultato; vuoto, nessun ordine', removeSort: 'togli l’ordine',
		page: 'pagina', pageNumber: 'pagina', pageSize: 'righe per pagina', pageHint: 'interi; senza righe per pagina, tutte le righe',
		query: 'la query', cancel: 'annulla', create: 'crea la query', update: 'aggiorna la query',
		edited: 'La query è stata modificata a mano: aggiornarla la sostituisce.',
		cantJoin: '{entity} non si può unire: nessuna tabella della procedura ha una relazione con essa',
		unread: 'L’assistente non può mostrare queste parti della query: la query che scrive le lascia fuori.',
		queryButton: 'query', fields: 'campi', allFields: 'tutti i campi', fieldLabel: 'etichetta', fieldsHint: 'i campi che legge, e l’etichetta di ognuno nel risultato (vuota: il suo nome)',
		columns: 'colonne', addColumn: 'aggiungi una colonna', removeColumn: 'togli la colonna', columnLabel: 'etichetta', columnExpression: 'espressione', columnsHint: 'etichetta: un’espressione su {v}, dopo i suoi campi',
		badLabel: 'un’etichetta è un nome (lettere, cifre e _, senza iniziare con una cifra) che nessun altro campo o colonna ha', includeFilterHint: 'su {v}, le righe di {entity} che include: {example}; vuoto, tutte', selectHint: 'un clic su una tabella del diagramma mostra qui ciò che legge'
	},
	de: {
		wizard: 'Assistent', title: 'Abfrage-Assistent', startFrom: 'ausgehend von',
		tablesHint: 'Klicke auf eine Tabelle, um zu wählen, was sie liest: ihre Felder, deren Bezeichnungen, eigene Spalten, ihren Filter und ihre Reihenfolge; das + einer Tabelle fügt ihre verwandten hinzu, das × entfernt sie.',
		filter: 'Filter', filterHint: 'auf p, die {entity}, von der die Abfrage ausgeht: {example}; leer, kein Filter',
		sort: 'Reihenfolge', addSort: 'Reihenfolge hinzufügen', ascending: 'aufsteigend', descending: 'absteigend', sortHint: 'nach den Spalten des Ergebnisses; leer, keine Reihenfolge', removeSort: 'Reihenfolge entfernen',
		page: 'Seite', pageNumber: 'Seite', pageSize: 'Zeilen pro Seite', pageHint: 'ganze Zahlen; ohne Zeilen pro Seite alle Zeilen',
		query: 'die Abfrage', cancel: 'abbrechen', create: 'Abfrage erstellen', update: 'Abfrage aktualisieren',
		edited: 'Die Abfrage wurde von Hand bearbeitet: Aktualisieren ersetzt sie.',
		cantJoin: '{entity} kann nicht verbunden werden: keine Tabelle des Assistenten hat eine Beziehung zu ihr',
		unread: 'Der Assistent kann diese Teile der Abfrage nicht zeigen: Die Abfrage, die er schreibt, lässt sie weg.',
		queryButton: 'Abfrage', fields: 'Felder', allFields: 'alle Felder', fieldLabel: 'Bezeichnung', fieldsHint: 'die Felder, die sie liest, und die Bezeichnung jedes Feldes im Ergebnis (leer: sein Name)',
		columns: 'Spalten', addColumn: 'Spalte hinzufügen', removeColumn: 'Spalte entfernen', columnLabel: 'Bezeichnung', columnExpression: 'Ausdruck', columnsHint: 'Bezeichnung: ein Ausdruck auf {v}, nach ihren Feldern',
		badLabel: 'eine Bezeichnung ist ein Name (Buchstaben, Ziffern und _, nicht mit einer Ziffer beginnend), den kein anderes Feld und keine andere Spalte hat', includeFilterHint: 'auf {v}, die Zeilen von {entity}, die sie einschließt: {example}; leer, alle', selectHint: 'ein Klick auf eine Tabelle des Diagramms zeigt hier, was sie liest'
	},
	nl: {
		wizard: 'wizard', title: 'Querywizard', startFrom: 'vertrekken van',
		tablesHint: 'Klik op een tabel om te kiezen wat ze leest: haar velden, hun labels, eigen kolommen, haar filter en haar volgorde; de + van een tabel voegt de gerelateerde toe, de × haalt hem weg.',
		filter: 'filter', filterHint: 'op p, de {entity} waar de query van vertrekt: {example}; leeg, geen filter',
		sort: 'volgorde', addSort: 'een volgorde toevoegen', ascending: 'oplopend', descending: 'aflopend', sortHint: 'op de kolommen van het resultaat; leeg, geen volgorde', removeSort: 'de volgorde verwijderen',
		page: 'pagina', pageNumber: 'pagina', pageSize: 'rijen per pagina', pageHint: 'gehele getallen; zonder rijen per pagina, alle rijen',
		query: 'de query', cancel: 'annuleren', create: 'de query maken', update: 'de query bijwerken',
		edited: 'De query is met de hand bewerkt: bijwerken vervangt hem.',
		cantJoin: '{entity} kan niet worden gekoppeld: geen tabel van de wizard heeft een relatie ermee',
		unread: 'De assistent kan deze delen van de query niet tonen: de query die hij schrijft laat ze weg.',
		queryButton: 'query', fields: 'velden', allFields: 'alle velden', fieldLabel: 'label', fieldsHint: 'de velden die ze leest, en het label van elk in het resultaat (leeg: zijn naam)',
		columns: 'kolommen', addColumn: 'een kolom toevoegen', removeColumn: 'de kolom verwijderen', columnLabel: 'label', columnExpression: 'expressie', columnsHint: 'label: een expressie op {v}, na haar velden',
		badLabel: 'een label is een naam (letters, cijfers en _, niet beginnend met een cijfer) die geen ander veld of kolom heeft', includeFilterHint: 'op {v}, de rijen van {entity} die ze insluit: {example}; leeg, allemaal', selectHint: 'een klik op een tabel van het diagram toont hier wat ze leest'
	},
	ca: {
		wizard: 'assistent', title: 'Assistent de consultes', startFrom: 'partir de',
		tablesHint: 'Fes clic en una taula per triar el que llegeix: els seus camps, les etiquetes, columnes pròpies, el filtre i l’ordre; el + d’una taula afegeix les relacionades, la × la treu.',
		filter: 'filtre', filterHint: 'sobre p, la {entity} de la qual parteix la consulta: {example}; buit, sense filtre',
		sort: 'ordre', addSort: 'afegir un ordre', ascending: 'ascendent', descending: 'descendent', sortHint: 'per les columnes del resultat; buit, sense ordre', removeSort: 'treure l’ordre',
		page: 'pàgina', pageNumber: 'pàgina', pageSize: 'files per pàgina', pageHint: 'enters; sense files per pàgina, totes les files',
		query: 'la consulta', cancel: 'cancel·lar', create: 'crear la consulta', update: 'actualitzar la consulta',
		edited: 'La consulta s’ha editat a mà: actualitzar-la la substitueix.',
		cantJoin: '{entity} no es pot unir: cap taula de l’assistent hi té una relació',
		unread: 'L’assistent no pot mostrar aquestes parts de la consulta: la consulta que escriu les deixa fora.',
		queryButton: 'consulta', fields: 'camps', allFields: 'tots els camps', fieldLabel: 'etiqueta', fieldsHint: 'els camps que llegeix, i l’etiqueta de cadascun al resultat (buida: el seu nom)',
		columns: 'columnes', addColumn: 'afegir una columna', removeColumn: 'treure la columna', columnLabel: 'etiqueta', columnExpression: 'expressió', columnsHint: 'etiqueta: una expressió sobre {v}, després dels seus camps',
		badLabel: 'una etiqueta és un nom (lletres, dígits i _, sense començar per un dígit) que cap altre camp ni columna no té', includeFilterHint: 'sobre {v}, les files de {entity} que inclou: {example}; buit, totes', selectHint: 'un clic en una taula del diagrama mostra aquí el que llegeix'
	},
	gl: {
		wizard: 'asistente', title: 'Asistente de consultas', startFrom: 'partir de',
		tablesHint: 'Fai clic nunha táboa para escoller o que le: os seus campos, as etiquetas, columnas propias, o filtro e a orde; o + dunha táboa engade as relacionadas, a × quítaa.',
		filter: 'filtro', filterHint: 'sobre p, a {entity} da que parte a consulta: {example}; baleiro, sen filtro',
		sort: 'orde', addSort: 'engadir unha orde', ascending: 'ascendente', descending: 'descendente', sortHint: 'polas columnas do resultado; baleiro, sen orde', removeSort: 'quitar a orde',
		page: 'páxina', pageNumber: 'páxina', pageSize: 'filas por páxina', pageHint: 'enteiros; sen filas por páxina, todas as filas',
		query: 'a consulta', cancel: 'cancelar', create: 'crear a consulta', update: 'actualizar a consulta',
		edited: 'A consulta editouse a man: actualizala substitúea.',
		cantJoin: '{entity} non se pode unir: ningunha táboa do asistente ten unha relación con ela',
		unread: 'O asistente non pode amosar estas partes da consulta: a consulta que escribe déixaas fóra.',
		queryButton: 'consulta', fields: 'campos', allFields: 'todos os campos', fieldLabel: 'etiqueta', fieldsHint: 'os campos que le, e a etiqueta de cada un no resultado (baleira: o seu nome)',
		columns: 'columnas', addColumn: 'engadir unha columna', removeColumn: 'quitar a columna', columnLabel: 'etiqueta', columnExpression: 'expresión', columnsHint: 'etiqueta: unha expresión sobre {v}, despois dos seus campos',
		badLabel: 'unha etiqueta é un nome (letras, díxitos e _, sen comezar por un díxito) que ningún outro campo nin columna ten', includeFilterHint: 'sobre {v}, as filas de {entity} que inclúe: {example}; baleiro, todas', selectHint: 'un clic nunha táboa do diagrama amosa aquí o que le'
	},
	eu: {
		wizard: 'morroia', title: 'Kontsulten morroia', startFrom: 'abiapuntua',
		tablesHint: 'Egin klik taula batean irakurtzen duena aukeratzeko: bere eremuak, haien etiketak, zutabe propioak, iragazkia eta ordena; taula baten +-ak erlazionatuak gehitzen ditu, ×-ak kentzen du.',
		filter: 'iragazkia', filterHint: 'p-ren gainean, kontsultaren abiapuntuko {entity}: {example}; hutsik, iragazkirik gabe',
		sort: 'ordena', addSort: 'gehitu ordena bat', ascending: 'gorakorra', descending: 'beherakorra', sortHint: 'emaitzaren zutabeen arabera; hutsik, ordenarik gabe', removeSort: 'kendu ordena',
		page: 'orria', pageNumber: 'orria', pageSize: 'errenkadak orriko', pageHint: 'zenbaki osoak; orriko errenkadarik gabe, errenkada guztiak',
		query: 'kontsulta', cancel: 'utzi', create: 'sortu kontsulta', update: 'eguneratu kontsulta',
		edited: 'Kontsulta eskuz editatu da: eguneratzeak ordezkatzen du.',
		cantJoin: '{entity} ezin da elkartu: morroiaren taula batek ere ez du harekin erlaziorik',
		unread: 'Laguntzaileak ezin ditu kontsultaren zati hauek erakutsi: idazten duen kontsultak kanpoan uzten ditu.',
		queryButton: 'kontsulta', fields: 'eremuak', allFields: 'eremu guztiak', fieldLabel: 'etiketa', fieldsHint: 'irakurtzen dituen eremuak, eta bakoitzaren etiketa emaitzan (hutsik: bere izena)',
		columns: 'zutabeak', addColumn: 'gehitu zutabe bat', removeColumn: 'kendu zutabea', columnLabel: 'etiketa', columnExpression: 'adierazpena', columnsHint: 'etiketa: {v}-ren gaineko adierazpen bat, bere eremuen ondoren',
		badLabel: 'etiketa izen bat da (letrak, digituak eta _, digitu batez hasi gabe), beste eremu edo zutaberik ez duena', includeFilterHint: '{v}-ren gainean, sartzen dituen {entity}-ren errenkadak: {example}; hutsik, guztiak', selectHint: 'diagramako taula batean klik eginez, irakurtzen duena hemen ikusten da'
	}
}

export const wizardMessagesOf = (locale: string | undefined): WizardMessages =>
	MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
