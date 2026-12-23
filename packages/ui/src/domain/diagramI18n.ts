import { Locale } from './i18n'

/** The texts of the forms of a diagram of entities: its filter, its options and the fields of a box */
export interface DiagramMessages {
	filter: string
	filterOn: string
	filterEntities: string
	apply: string
	options: string
	fieldsOf: string
	fieldsHint: string
	closePanel: string
	descriptions: string
	properties: string
	relations: string
	relationsHint: string
	fieldOrder: string
	fieldOrderAlphabetical: string
	fieldOrderDeclared: string
	arrangeCentered: string
}

type Row = [keyof DiagramMessages, string, string, string, string, string, string, string, string, string, string]

/** key, then en, es, pt, fr, it, de, nl, ca, gl, eu (λORM's terms, entity and property, as each language says them elsewhere) */
const ROWS: Row[] = [
	['filter', 'Filter', 'Filtrar', 'Filtrar', 'Filtrer', 'Filtra', 'Filtern', 'Filteren', 'Filtra', 'Filtrar', 'Iragazi'],
	['filterOn', 'a filter is applied', 'hay un filtro aplicado', 'há um filtro aplicado', 'un filtre est appliqué', 'è applicato un filtro', 'ein Filter ist aktiv', 'er is een filter toegepast', 'hi ha un filtre aplicat', 'hai un filtro aplicado', 'iragazki bat aplikatuta dago'],
	['filterEntities', 'Filter entities', 'Filtrar entidades', 'Filtrar entidades', 'Filtrer les entités', 'Filtra le entità', 'Entitäten filtern', 'Entiteiten filteren', 'Filtra les entitats', 'Filtrar entidades', 'Iragazi entitateak'],
	['apply', 'Apply', 'Aplicar', 'Aplicar', 'Appliquer', 'Applica', 'Anwenden', 'Toepassen', 'Aplica', 'Aplicar', 'Aplikatu'],
	['options', 'Options', 'Opciones', 'Opções', 'Options', 'Opzioni', 'Optionen', 'Opties', 'Opcions', 'Opcións', 'Aukerak'],
	['fieldsOf', 'Fields of {name}', 'Campos de {name}', 'Campos de {name}', 'Champs de {name}', 'Campi di {name}', 'Felder von {name}', 'Velden van {name}', 'Camps de {name}', 'Campos de {name}', '{name}(r)en eremuak'],
	['fieldsHint', 'The ones its box shows', 'Los que muestra su caja', 'Os que sua caixa mostra', 'Ceux que sa boîte affiche', 'Quelli che mostra il suo riquadro', 'Die, die sein Kasten zeigt', 'Die zijn vak toont', 'Els que mostra la seva caixa', 'Os que mostra a súa caixa', 'Bere koadroak erakusten dituenak'],
	['closePanel', 'Close', 'Cerrar', 'Fechar', 'Fermer', 'Chiudi', 'Schließen', 'Sluiten', 'Tanca', 'Pechar', 'Itxi'],
	['descriptions', 'show descriptions', 'mostrar descripciones', 'mostrar descrições', 'afficher les descriptions', 'mostra le descrizioni', 'Beschreibungen anzeigen', 'beschrijvingen tonen', 'mostra les descripcions', 'mostrar descricións', 'erakutsi deskribapenak'],
	['properties', 'Properties', 'Propiedades', 'Propriedades', 'Propriétés', 'Proprietà', 'Eigenschaften', 'Eigenschappen', 'Propietats', 'Propiedades', 'Propietateak'],
	['relations', 'Relations', 'Relaciones', 'Relações', 'Relations', 'Relazioni', 'Beziehungen', 'Relaties', 'Relacions', 'Relacións', 'Erlazioak'],
	['relationsHint', 'Checked: its entity is in the diagram', 'Marcada: su entidad está en el diagrama', 'Marcada: sua entidade está no diagrama', 'Cochée : son entité est dans le diagramme', 'Selezionata: la sua entità è nel diagramma', 'Markiert: ihre Entität ist im Diagramm', 'Aangevinkt: de entiteit staat in het diagram', 'Marcada: la seva entitat és al diagrama', 'Marcada: a súa entidade está no diagrama', 'Markatuta: bere entitatea diagraman dago'],
	['fieldOrder', 'Order of the fields', 'Orden de los campos', 'Ordem dos campos', 'Ordre des champs', 'Ordine dei campi', 'Reihenfolge der Felder', 'Volgorde van de velden', 'Ordre dels camps', 'Orde dos campos', 'Eremuen ordena'],
	['fieldOrderAlphabetical', 'alphabetical', 'alfabético', 'alfabética', 'alphabétique', 'alfabetico', 'alphabetisch', 'alfabetisch', 'alfabètic', 'alfabética', 'alfabetikoa'],
	['fieldOrderDeclared', 'as in the entity', 'como en la entidad', 'como na entidade', "comme dans l'entité", "come nell'entità", 'wie in der Entität', 'zoals in de entiteit', "com a l'entitat", 'como na entidade', 'entitatean bezala'],
	['arrangeCentered', 'the entity in the centre', 'la entidad en el centro', 'a entidade no centro', "l'entité au centre", "l'entità al centro", 'die Entität in der Mitte', 'de entiteit in het midden', "l'entitat al centre", 'a entidade no centro', 'entitatea erdian']
]

const ORDER: Locale[] = ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']

const BY_LOCALE = Object.fromEntries(ORDER.map((locale, i) => [locale, Object.fromEntries(ROWS.map(row => [row[0], row[i + 1]])) as unknown as DiagramMessages])) as Record<Locale, DiagramMessages>

export const diagramMessagesOf = (locale: string | undefined): DiagramMessages =>
	BY_LOCALE[locale as Locale] ?? BY_LOCALE[(locale ?? '').slice(0, 2) as Locale] ?? BY_LOCALE.en
