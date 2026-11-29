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
	edit: string
	none: string
	diagramNote: string
}

const en: MappingMessages = {
	title: 'Mapping {name}', entities: 'Entities', diagram: 'Diagram', entity: 'Entity', table: 'Table', property: 'Property', column: 'Column', type: 'Type', dbType: 'Type in the database',
	properties: '{n} properties', filter: 'Filter: entity, table, property, column', edit: 'Edit', none: 'No entity matches.',
	diagramNote: 'The tables of the mapping; each table says the entity and its table (entity : mapping), each row the property and its column (property : mapping).'
}

const MESSAGES: Record<Locale, MappingMessages> = {
	en,
	es: {
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidad', table: 'Tabla', property: 'Propiedad', column: 'Columna', type: 'Tipo', dbType: 'Tipo en la base',
		properties: '{n} propiedades', filter: 'Filtrar: entidad, tabla, propiedad, columna', edit: 'Editar', none: 'Ninguna entidad coincide.',
		diagramNote: 'Las tablas del mapping; cada tabla dice la entidad y su tabla (entidad : mapping), cada fila la propiedad y su columna (propiedad : mapping).'
	},
	pt: {
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidade', table: 'Tabela', property: 'Propriedade', column: 'Coluna', type: 'Tipo', dbType: 'Tipo no banco',
		properties: '{n} propriedades', filter: 'Filtrar: entidade, tabela, propriedade, coluna', edit: 'Editar', none: 'Nenhuma entidade coincide.',
		diagramNote: 'As tabelas do mapping; cada tabela diz a entidade e sua tabela (entidade : mapping), cada linha a propriedade e sua coluna (propriedade : mapping).'
	},
	fr: {
		title: 'Mapping {name}', entities: 'Entités', diagram: 'Diagramme', entity: 'Entité', table: 'Table', property: 'Propriété', column: 'Colonne', type: 'Type', dbType: 'Type dans la base',
		properties: '{n} propriétés', filter: 'Filtrer : entité, table, propriété, colonne', edit: 'Modifier', none: 'Aucune entité ne correspond.',
		diagramNote: 'Les tables du mapping ; chaque table dit l’entité et sa table (entité : mapping), chaque ligne la propriété et sa colonne (propriété : mapping).'
	},
	it: {
		title: 'Mapping {name}', entities: 'Entità', diagram: 'Diagramma', entity: 'Entità', table: 'Tabella', property: 'Proprietà', column: 'Colonna', type: 'Tipo', dbType: 'Tipo nel database',
		properties: '{n} proprietà', filter: 'Filtra: entità, tabella, proprietà, colonna', edit: 'Modifica', none: 'Nessuna entità corrisponde.',
		diagramNote: 'Le tabelle del mapping; ogni tabella dice l’entità e la sua tabella (entità : mapping), ogni riga la proprietà e la sua colonna (proprietà : mapping).'
	},
	de: {
		title: 'Mapping {name}', entities: 'Entitäten', diagram: 'Diagramm', entity: 'Entität', table: 'Tabelle', property: 'Eigenschaft', column: 'Spalte', type: 'Typ', dbType: 'Typ in der Datenbank',
		properties: '{n} Eigenschaften', filter: 'Filtern: Entität, Tabelle, Eigenschaft, Spalte', edit: 'Bearbeiten', none: 'Keine Entität passt.',
		diagramNote: 'Die Tabellen des Mappings; jede Tabelle nennt die Entität und ihre Tabelle (Entität : Mapping), jede Zeile die Eigenschaft und ihre Spalte (Eigenschaft : Mapping).'
	},
	nl: {
		title: 'Mapping {name}', entities: 'Entiteiten', diagram: 'Diagram', entity: 'Entiteit', table: 'Tabel', property: 'Eigenschap', column: 'Kolom', type: 'Type', dbType: 'Type in de database',
		properties: '{n} eigenschappen', filter: 'Filteren: entiteit, tabel, eigenschap, kolom', edit: 'Bewerken', none: 'Geen entiteit komt overeen.',
		diagramNote: 'De tabellen van de mapping; elke tabel zegt de entiteit en haar tabel (entiteit : mapping), elke rij de eigenschap en haar kolom (eigenschap : mapping).'
	},
	ca: {
		title: 'Mapping {name}', entities: 'Entitats', diagram: 'Diagrama', entity: 'Entitat', table: 'Taula', property: 'Propietat', column: 'Columna', type: 'Tipus', dbType: 'Tipus a la base',
		properties: '{n} propietats', filter: 'Filtrar: entitat, taula, propietat, columna', edit: 'Editar', none: 'Cap entitat coincideix.',
		diagramNote: 'Les taules del mapping; cada taula diu l’entitat i la seva taula (entitat : mapping), cada fila la propietat i la seva columna (propietat : mapping).'
	},
	gl: {
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidade', table: 'Táboa', property: 'Propiedade', column: 'Columna', type: 'Tipo', dbType: 'Tipo na base',
		properties: '{n} propiedades', filter: 'Filtrar: entidade, táboa, propiedade, columna', edit: 'Editar', none: 'Ningunha entidade coincide.',
		diagramNote: 'As táboas do mapping; cada táboa di a entidade e a súa táboa (entidade : mapping), cada fila a propiedade e a súa columna (propiedade : mapping).'
	},
	eu: {
		title: '{name} mappinga', entities: 'Entitateak', diagram: 'Diagrama', entity: 'Entitatea', table: 'Taula', property: 'Propietatea', column: 'Zutabea', type: 'Mota', dbType: 'Mota datu-basean',
		properties: '{n} propietate', filter: 'Iragazi: entitatea, taula, propietatea, zutabea', edit: 'Editatu', none: 'Ez dago bat datorren entitaterik.',
		diagramNote: 'Mappingaren taulak; taula bakoitzak entitatea eta bere taula dio (entitatea : mapping), errenkada bakoitzak propietatea eta bere zutabea (propietatea : mapping).'
	}
}

export const mappingMessagesOf = (locale: string | undefined): MappingMessages => MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
