import { Locale } from './i18n'

/** The texts of the view of a mapping (MappingView): its entities with their tables and columns, and their diagram */
export interface MappingMessages {
	title: string
	entities: string
	diagram: string
	entity: string
	table: string
	property: string
	column: string
	type: string
	dbType: string
	properties: string
	filter: string
	none: string
	diagramNote: string
	list: string
	config: string
	columns: string
	length: string
	precision: string
	scale: string
	readExp: string
	move: string
	moveHint: string
	reset: string
	details: string
	usedTwice: string
	summary: string
	diagramHint: string
}

const en: MappingMessages = {
	columns: 'Columns', length: 'Length', precision: 'Precision', scale: 'Scale', readExp: 'Read expression', move: 'Move {name}', moveHint: 'Drag it to its place in the table, or ↑ ↓', reset: 'Take what the mapping says of {name} out', details: 'Details of {name}', usedTwice: 'Two properties have the column {name}', summary: '{tables} tables · {columns} columns', diagramHint: 'click: see its table and its columns · double click: open the entity · wheel: zoom · drag: move',
	title: 'Mapping {name}', entities: 'Entities', diagram: 'Diagram', entity: 'Entity', table: 'Table', property: 'Property', column: 'Column', type: 'Type', dbType: 'Type in the database',
	properties: '{n} properties', filter: 'Filter: entity, table, property, column', none: 'No entity matches.',
	diagramNote: 'The tables of the mapping; each table says the entity and its table (entity : mapping), each row the property and its column (property : mapping).',
		list: 'List', config: 'Config'
}

const MESSAGES: Record<Locale, MappingMessages> = {
	en,
	es: {
		columns: 'Columnas', length: 'Largo', precision: 'Precisión', scale: 'Escala', readExp: 'Expresión de lectura', move: 'Mover {name}', moveHint: 'Arrastrala a su lugar en la tabla, o ↑ ↓', reset: 'Quitar lo que el mapping dice de {name}', details: 'Detalles de {name}', usedTwice: 'Dos propiedades tienen la columna {name}', summary: '{tables} tablas · {columns} columnas', diagramHint: 'clic: ver su tabla y sus columnas · doble clic: abrir la entidad · rueda: zoom · arrastrar: mover',
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidad', table: 'Tabla', property: 'Propiedad', column: 'Columna', type: 'Tipo', dbType: 'Tipo en la base',
		properties: '{n} propiedades', filter: 'Filtrar: entidad, tabla, propiedad, columna', none: 'Ninguna entidad coincide.',
		diagramNote: 'Las tablas del mapping; cada tabla dice la entidad y su tabla (entidad : mapping), cada fila la propiedad y su columna (propiedad : mapping).',
		list: 'Lista', config: 'Config'
	},
	pt: {
		columns: 'Colunas', length: 'Comprimento', precision: 'Precisão', scale: 'Escala', readExp: 'Expressão de leitura', move: 'Mover {name}', moveHint: 'Arraste-a para seu lugar na tabela, ou ↑ ↓', reset: 'Tirar o que o mapping diz de {name}', details: 'Detalhes de {name}', usedTwice: 'Duas propriedades têm a coluna {name}', summary: '{tables} tabelas · {columns} colunas', diagramHint: 'clique: ver sua tabela e suas colunas · clique duplo: abrir a entidade · roda: zoom · arrastar: mover',
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidade', table: 'Tabela', property: 'Propriedade', column: 'Coluna', type: 'Tipo', dbType: 'Tipo no banco',
		properties: '{n} propriedades', filter: 'Filtrar: entidade, tabela, propriedade, coluna', none: 'Nenhuma entidade coincide.',
		diagramNote: 'As tabelas do mapping; cada tabela diz a entidade e sua tabela (entidade : mapping), cada linha a propriedade e sua coluna (propriedade : mapping).',
		list: 'Lista', config: 'Config'
	},
	fr: {
		columns: 'Colonnes', length: 'Longueur', precision: 'Précision', scale: 'Échelle', readExp: 'Expression de lecture', move: 'Déplacer {name}', moveHint: 'Glissez-la à sa place dans la table, ou ↑ ↓', reset: 'Retirer ce que le mapping dit de {name}', details: 'Détails de {name}', usedTwice: 'Deux propriétés ont la colonne {name}', summary: '{tables} tables · {columns} colonnes', diagramHint: 'clic : voir sa table et ses colonnes · double clic : ouvrir l’entité · molette : zoom · glisser : déplacer',
		title: 'Mapping {name}', entities: 'Entités', diagram: 'Diagramme', entity: 'Entité', table: 'Table', property: 'Propriété', column: 'Colonne', type: 'Type', dbType: 'Type dans la base',
		properties: '{n} propriétés', filter: 'Filtrer : entité, table, propriété, colonne', none: 'Aucune entité ne correspond.',
		diagramNote: 'Les tables du mapping ; chaque table dit l’entité et sa table (entité : mapping), chaque ligne la propriété et sa colonne (propriété : mapping).',
		list: 'Liste', config: 'Config'
	},
	it: {
		columns: 'Colonne', length: 'Lunghezza', precision: 'Precisione', scale: 'Scala', readExp: 'Espressione di lettura', move: 'Sposta {name}', moveHint: 'Trascinala al suo posto nella tabella, o ↑ ↓', reset: 'Togli ciò che il mapping dice di {name}', details: 'Dettagli di {name}', usedTwice: 'Due proprietà hanno la colonna {name}', summary: '{tables} tabelle · {columns} colonne', diagramHint: 'clic: vedere la sua tabella e le sue colonne · doppio clic: aprire l’entità · rotella: zoom · trascinare: spostare',
		title: 'Mapping {name}', entities: 'Entità', diagram: 'Diagramma', entity: 'Entità', table: 'Tabella', property: 'Proprietà', column: 'Colonna', type: 'Tipo', dbType: 'Tipo nel database',
		properties: '{n} proprietà', filter: 'Filtra: entità, tabella, proprietà, colonna', none: 'Nessuna entità corrisponde.',
		diagramNote: 'Le tabelle del mapping; ogni tabella dice l’entità e la sua tabella (entità : mapping), ogni riga la proprietà e la sua colonna (proprietà : mapping).',
		list: 'Elenco', config: 'Config'
	},
	de: {
		columns: 'Spalten', length: 'Länge', precision: 'Genauigkeit', scale: 'Nachkommastellen', readExp: 'Leseausdruck', move: '{name} verschieben', moveHint: 'An ihren Platz in der Tabelle ziehen, oder ↑ ↓', reset: 'Entfernen, was das Mapping über {name} sagt', details: 'Details zu {name}', usedTwice: 'Zwei Eigenschaften haben die Spalte {name}', summary: '{tables} Tabellen · {columns} Spalten', diagramHint: 'Klick: Tabelle und Spalten ansehen · Doppelklick: Entität öffnen · Rad: Zoom · Ziehen: verschieben',
		title: 'Mapping {name}', entities: 'Entitäten', diagram: 'Diagramm', entity: 'Entität', table: 'Tabelle', property: 'Eigenschaft', column: 'Spalte', type: 'Typ', dbType: 'Typ in der Datenbank',
		properties: '{n} Eigenschaften', filter: 'Filtern: Entität, Tabelle, Eigenschaft, Spalte', none: 'Keine Entität passt.',
		diagramNote: 'Die Tabellen des Mappings; jede Tabelle nennt die Entität und ihre Tabelle (Entität : Mapping), jede Zeile die Eigenschaft und ihre Spalte (Eigenschaft : Mapping).',
		list: 'Liste', config: 'Config'
	},
	nl: {
		columns: 'Kolommen', length: 'Lengte', precision: 'Precisie', scale: 'Schaal', readExp: 'Leesexpressie', move: '{name} verplaatsen', moveHint: 'Sleep naar de plaats in de tabel, of ↑ ↓', reset: 'Verwijderen wat de mapping over {name} zegt', details: 'Details van {name}', usedTwice: 'Twee eigenschappen hebben de kolom {name}', summary: '{tables} tabellen · {columns} kolommen', diagramHint: 'klik: tabel en kolommen zien · dubbelklik: de entiteit openen · wiel: zoom · slepen: verplaatsen',
		title: 'Mapping {name}', entities: 'Entiteiten', diagram: 'Diagram', entity: 'Entiteit', table: 'Tabel', property: 'Eigenschap', column: 'Kolom', type: 'Type', dbType: 'Type in de database',
		properties: '{n} eigenschappen', filter: 'Filteren: entiteit, tabel, eigenschap, kolom', none: 'Geen entiteit komt overeen.',
		diagramNote: 'De tabellen van de mapping; elke tabel zegt de entiteit en haar tabel (entiteit : mapping), elke rij de eigenschap en haar kolom (eigenschap : mapping).',
		list: 'Lijst', config: 'Config'
	},
	ca: {
		columns: 'Columnes', length: 'Longitud', precision: 'Precisió', scale: 'Escala', readExp: 'Expressió de lectura', move: 'Mou {name}', moveHint: 'Arrossega-la al seu lloc a la taula, o ↑ ↓', reset: 'Treu el que el mapping diu de {name}', details: 'Detalls de {name}', usedTwice: 'Dues propietats tenen la columna {name}', summary: '{tables} taules · {columns} columnes', diagramHint: 'clic: veure’n la taula i les columnes · doble clic: obrir l’entitat · roda: zoom · arrossegar: moure',
		title: 'Mapping {name}', entities: 'Entitats', diagram: 'Diagrama', entity: 'Entitat', table: 'Taula', property: 'Propietat', column: 'Columna', type: 'Tipus', dbType: 'Tipus a la base',
		properties: '{n} propietats', filter: 'Filtrar: entitat, taula, propietat, columna', none: 'Cap entitat coincideix.',
		diagramNote: 'Les taules del mapping; cada taula diu l’entitat i la seva taula (entitat : mapping), cada fila la propietat i la seva columna (propietat : mapping).',
		list: 'Llista', config: 'Config'
	},
	gl: {
		columns: 'Columnas', length: 'Lonxitude', precision: 'Precisión', scale: 'Escala', readExp: 'Expresión de lectura', move: 'Mover {name}', moveHint: 'Arrástraa ao seu lugar na táboa, ou ↑ ↓', reset: 'Quitar o que o mapping di de {name}', details: 'Detalles de {name}', usedTwice: 'Dúas propiedades teñen a columna {name}', summary: '{tables} táboas · {columns} columnas', diagramHint: 'clic: ver a súa táboa e as súas columnas · dobre clic: abrir a entidade · roda: zoom · arrastrar: mover',
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidade', table: 'Táboa', property: 'Propiedade', column: 'Columna', type: 'Tipo', dbType: 'Tipo na base',
		properties: '{n} propiedades', filter: 'Filtrar: entidade, táboa, propiedade, columna', none: 'Ningunha entidade coincide.',
		diagramNote: 'As táboas do mapping; cada táboa di a entidade e a súa táboa (entidade : mapping), cada fila a propiedade e a súa columna (propiedade : mapping).',
		list: 'Lista', config: 'Config'
	},
	eu: {
		columns: 'Zutabeak', length: 'Luzera', precision: 'Zehaztasuna', scale: 'Eskala', readExp: 'Irakurketa-adierazpena', move: 'Mugitu {name}', moveHint: 'Arrastatu taulako bere lekura, edo ↑ ↓', reset: 'Kendu mapping-ak {name}(r)i buruz dioena', details: '{name}(r)en xehetasunak', usedTwice: 'Bi propietatek dute {name} zutabea', summary: '{tables} taula · {columns} zutabe', diagramHint: 'klik: taula eta zutabeak ikusi · klik bikoitza: entitatea ireki · gurpila: zoom · arrastatu: mugitu',
		title: '{name} mappinga', entities: 'Entitateak', diagram: 'Diagrama', entity: 'Entitatea', table: 'Taula', property: 'Propietatea', column: 'Zutabea', type: 'Mota', dbType: 'Mota datu-basean',
		properties: '{n} propietate', filter: 'Iragazi: entitatea, taula, propietatea, zutabea', none: 'Ez dago bat datorren entitaterik.',
		diagramNote: 'Mappingaren taulak; taula bakoitzak entitatea eta bere taula dio (entitatea : mapping), errenkada bakoitzak propietatea eta bere zutabea (propietatea : mapping).',
		list: 'Zerrenda', config: 'Config'
	}
}

export const mappingMessagesOf = (locale: string | undefined): MappingMessages => MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
