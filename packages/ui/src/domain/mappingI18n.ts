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
	list: string
	config: string
	save: string
	saving: string
	cancel: string
	saved: string
	notInSchema: string
	sameName: string
	notObject: string
}

const en: MappingMessages = {
	title: 'Mapping {name}', entities: 'Entities', diagram: 'Diagram', entity: 'Entity', table: 'Table', property: 'Property', column: 'Column', type: 'Type', dbType: 'Type in the database',
	properties: '{n} properties', filter: 'Filter: entity, table, property, column', edit: 'Edit', none: 'No entity matches.',
	diagramNote: 'The tables of the mapping; each table says the entity and its table (entity : mapping), each row the property and its column (property : mapping).',
		list: 'List', config: 'Config', save: 'Save', saving: 'Saving…', cancel: 'Cancel', saved: 'Saved: the gateway reloads the schema', notInSchema: 'This mapping is not in the lambdaORM.yaml', sameName: 'The name of the mapping stays {name}: rename it from the tree', notObject: 'The configuration of a mapping is an object (name, extends, entities)'
}

const MESSAGES: Record<Locale, MappingMessages> = {
	en,
	es: {
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidad', table: 'Tabla', property: 'Propiedad', column: 'Columna', type: 'Tipo', dbType: 'Tipo en la base',
		properties: '{n} propiedades', filter: 'Filtrar: entidad, tabla, propiedad, columna', edit: 'Editar', none: 'Ninguna entidad coincide.',
		diagramNote: 'Las tablas del mapping; cada tabla dice la entidad y su tabla (entidad : mapping), cada fila la propiedad y su columna (propiedad : mapping).',
		list: 'Lista', config: 'Config', save: 'Guardar', saving: 'Guardando…', cancel: 'Cancelar', saved: 'Guardado: la gateway recarga el esquema', notInSchema: 'Este mapping no está en el lambdaORM.yaml', sameName: 'El nombre del mapping sigue siendo {name}: renómbralo desde el árbol', notObject: 'La configuración de un mapping es un objeto (name, extends, entities)'
	},
	pt: {
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidade', table: 'Tabela', property: 'Propriedade', column: 'Coluna', type: 'Tipo', dbType: 'Tipo no banco',
		properties: '{n} propriedades', filter: 'Filtrar: entidade, tabela, propriedade, coluna', edit: 'Editar', none: 'Nenhuma entidade coincide.',
		diagramNote: 'As tabelas do mapping; cada tabela diz a entidade e sua tabela (entidade : mapping), cada linha a propriedade e sua coluna (propriedade : mapping).',
		list: 'Lista', config: 'Config', save: 'Salvar', saving: 'Salvando…', cancel: 'Cancelar', saved: 'Salvo: a gateway recarrega o esquema', notInSchema: 'Este mapping não está no lambdaORM.yaml', sameName: 'O nome do mapping continua {name}: renomeie-o pela árvore', notObject: 'A configuração de um mapping é um objeto (name, extends, entities)'
	},
	fr: {
		title: 'Mapping {name}', entities: 'Entités', diagram: 'Diagramme', entity: 'Entité', table: 'Table', property: 'Propriété', column: 'Colonne', type: 'Type', dbType: 'Type dans la base',
		properties: '{n} propriétés', filter: 'Filtrer : entité, table, propriété, colonne', edit: 'Modifier', none: 'Aucune entité ne correspond.',
		diagramNote: 'Les tables du mapping ; chaque table dit l’entité et sa table (entité : mapping), chaque ligne la propriété et sa colonne (propriété : mapping).',
		list: 'Liste', config: 'Config', save: 'Enregistrer', saving: 'Enregistrement…', cancel: 'Annuler', saved: 'Enregistré : la passerelle recharge le schéma', notInSchema: 'Ce mapping n’est pas dans le lambdaORM.yaml', sameName: 'Le nom du mapping reste {name} : renommez-le depuis l’arbre', notObject: 'La configuration d’un mapping est un objet (name, extends, entities)'
	},
	it: {
		title: 'Mapping {name}', entities: 'Entità', diagram: 'Diagramma', entity: 'Entità', table: 'Tabella', property: 'Proprietà', column: 'Colonna', type: 'Tipo', dbType: 'Tipo nel database',
		properties: '{n} proprietà', filter: 'Filtra: entità, tabella, proprietà, colonna', edit: 'Modifica', none: 'Nessuna entità corrisponde.',
		diagramNote: 'Le tabelle del mapping; ogni tabella dice l’entità e la sua tabella (entità : mapping), ogni riga la proprietà e la sua colonna (proprietà : mapping).',
		list: 'Elenco', config: 'Config', save: 'Salva', saving: 'Salvataggio…', cancel: 'Annulla', saved: 'Salvato: il gateway ricarica lo schema', notInSchema: 'Questo mapping non è nel lambdaORM.yaml', sameName: 'Il nome del mapping resta {name}: rinominalo dall’albero', notObject: 'La configurazione di un mapping è un oggetto (name, extends, entities)'
	},
	de: {
		title: 'Mapping {name}', entities: 'Entitäten', diagram: 'Diagramm', entity: 'Entität', table: 'Tabelle', property: 'Eigenschaft', column: 'Spalte', type: 'Typ', dbType: 'Typ in der Datenbank',
		properties: '{n} Eigenschaften', filter: 'Filtern: Entität, Tabelle, Eigenschaft, Spalte', edit: 'Bearbeiten', none: 'Keine Entität passt.',
		diagramNote: 'Die Tabellen des Mappings; jede Tabelle nennt die Entität und ihre Tabelle (Entität : Mapping), jede Zeile die Eigenschaft und ihre Spalte (Eigenschaft : Mapping).',
		list: 'Liste', config: 'Config', save: 'Speichern', saving: 'Wird gespeichert…', cancel: 'Abbrechen', saved: 'Gespeichert: das Gateway lädt das Schema neu', notInSchema: 'Dieses Mapping ist nicht in der lambdaORM.yaml', sameName: 'Der Name des Mappings bleibt {name}: benenne es im Baum um', notObject: 'Die Konfiguration eines Mappings ist ein Objekt (name, extends, entities)'
	},
	nl: {
		title: 'Mapping {name}', entities: 'Entiteiten', diagram: 'Diagram', entity: 'Entiteit', table: 'Tabel', property: 'Eigenschap', column: 'Kolom', type: 'Type', dbType: 'Type in de database',
		properties: '{n} eigenschappen', filter: 'Filteren: entiteit, tabel, eigenschap, kolom', edit: 'Bewerken', none: 'Geen entiteit komt overeen.',
		diagramNote: 'De tabellen van de mapping; elke tabel zegt de entiteit en haar tabel (entiteit : mapping), elke rij de eigenschap en haar kolom (eigenschap : mapping).',
		list: 'Lijst', config: 'Config', save: 'Opslaan', saving: 'Opslaan…', cancel: 'Annuleren', saved: 'Opgeslagen: de gateway laadt het schema opnieuw', notInSchema: 'Deze mapping staat niet in de lambdaORM.yaml', sameName: 'De naam van de mapping blijft {name}: hernoem hem in de boom', notObject: 'De configuratie van een mapping is een object (name, extends, entities)'
	},
	ca: {
		title: 'Mapping {name}', entities: 'Entitats', diagram: 'Diagrama', entity: 'Entitat', table: 'Taula', property: 'Propietat', column: 'Columna', type: 'Tipus', dbType: 'Tipus a la base',
		properties: '{n} propietats', filter: 'Filtrar: entitat, taula, propietat, columna', edit: 'Editar', none: 'Cap entitat coincideix.',
		diagramNote: 'Les taules del mapping; cada taula diu l’entitat i la seva taula (entitat : mapping), cada fila la propietat i la seva columna (propietat : mapping).',
		list: 'Llista', config: 'Config', save: 'Desa', saving: 'Desant…', cancel: 'Cancel·la', saved: 'Desat: la passarel·la recarrega l’esquema', notInSchema: 'Aquest mapping no és al lambdaORM.yaml', sameName: 'El nom del mapping continua sent {name}: reanomena’l des de l’arbre', notObject: 'La configuració d’un mapping és un objecte (name, extends, entities)'
	},
	gl: {
		title: 'Mapping {name}', entities: 'Entidades', diagram: 'Diagrama', entity: 'Entidade', table: 'Táboa', property: 'Propiedade', column: 'Columna', type: 'Tipo', dbType: 'Tipo na base',
		properties: '{n} propiedades', filter: 'Filtrar: entidade, táboa, propiedade, columna', edit: 'Editar', none: 'Ningunha entidade coincide.',
		diagramNote: 'As táboas do mapping; cada táboa di a entidade e a súa táboa (entidade : mapping), cada fila a propiedade e a súa columna (propiedade : mapping).',
		list: 'Lista', config: 'Config', save: 'Gardar', saving: 'Gardando…', cancel: 'Cancelar', saved: 'Gardado: a pasarela recarga o esquema', notInSchema: 'Este mapping non está no lambdaORM.yaml', sameName: 'O nome do mapping segue sendo {name}: renoméao desde a árbore', notObject: 'A configuración dun mapping é un obxecto (name, extends, entities)'
	},
	eu: {
		title: '{name} mappinga', entities: 'Entitateak', diagram: 'Diagrama', entity: 'Entitatea', table: 'Taula', property: 'Propietatea', column: 'Zutabea', type: 'Mota', dbType: 'Mota datu-basean',
		properties: '{n} propietate', filter: 'Iragazi: entitatea, taula, propietatea, zutabea', edit: 'Editatu', none: 'Ez dago bat datorren entitaterik.',
		diagramNote: 'Mappingaren taulak; taula bakoitzak entitatea eta bere taula dio (entitatea : mapping), errenkada bakoitzak propietatea eta bere zutabea (propietatea : mapping).',
		list: 'Zerrenda', config: 'Config', save: 'Gorde', saving: 'Gordetzen…', cancel: 'Utzi', saved: 'Gordeta: pasabideak eskema berriro kargatzen du', notInSchema: 'Mapping hau ez dago lambdaORM.yaml-en', sameName: 'Mapping-aren izena {name} da: aldatu izena zuhaitzetik', notObject: 'Mapping baten konfigurazioa objektu bat da (name, extends, entities)'
	}
}

export const mappingMessagesOf = (locale: string | undefined): MappingMessages => MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
