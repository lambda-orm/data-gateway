import { Locale } from './i18n'

/**
 * The texts of the trace of an execution (TraceView, docs/TRACE.md). λORM's names (trace, span, execute, compile,
 * sentence, includes…) are not translated.
 */
export interface TraceMessages {
	/** the check next to run */
	check: string
	checkHint: string
	empty: string
	tracing: string
	none: string
	total: string
	sentences: string
	connections: string
	errors: string
	copy: string
	copied: string
	start: string
	duration: string
	expandAll: string
	collapseAll: string
}

const en: TraceMessages = {
	check: 'trace', checkHint: 'Run returns, besides its result, what λORM did for it (its sentences, includes, connections and times): in the tab trace, live while it runs',
	empty: 'Run the query: its trace shows what λORM did for it.', tracing: 'tracing…',
	none: 'This gateway gave no trace (it needs a data-gateway in Rust ≥ 9.15).',
	total: 'total', sentences: 'sentences', connections: 'connections', errors: 'errors', copy: 'copy', copied: 'copied',
	start: 'start', duration: 'duration', expandAll: 'expand all', collapseAll: 'collapse all'
}

const MESSAGES: Record<Locale, TraceMessages> = {
	en,
	es: {
		check: 'trace', checkHint: 'Run devuelve, además de su resultado, lo que λORM hizo para él (sus sentencias, includes, conexiones y tiempos): en la solapa trace, en vivo mientras corre',
		empty: 'Ejecutá la consulta: su trace muestra lo que λORM hizo para ella.', tracing: 'trazando…',
		none: 'Este gateway no dio el trace (necesita un data-gateway en Rust ≥ 9.15).',
		total: 'total', sentences: 'sentencias', connections: 'conexiones', errors: 'errores', copy: 'copiar', copied: 'copiado',
		start: 'inicio', duration: 'duración', expandAll: 'expandir todo', collapseAll: 'contraer todo'
	},
	pt: {
		check: 'trace', checkHint: 'Run devolve, além do resultado, o que o λORM fez para ele (as sentenças, includes, conexões e tempos): na aba trace, ao vivo enquanto corre',
		empty: 'Execute a consulta: o trace mostra o que o λORM fez para ela.', tracing: 'rastreando…',
		none: 'Este gateway não deu o trace (precisa de um data-gateway em Rust ≥ 9.15).',
		total: 'total', sentences: 'sentenças', connections: 'conexões', errors: 'erros', copy: 'copiar', copied: 'copiado',
		start: 'início', duration: 'duração', expandAll: 'expandir tudo', collapseAll: 'recolher tudo'
	},
	fr: {
		check: 'trace', checkHint: 'Run renvoie, en plus du résultat, ce que λORM a fait pour lui (ses sentences, includes, connexions et durées) : dans l\'onglet trace, en direct pendant l\'exécution',
		empty: 'Exécutez la requête : son trace montre ce que λORM a fait pour elle.', tracing: 'traçage…',
		none: 'Ce gateway n\'a pas donné de trace (il faut un data-gateway en Rust ≥ 9.15).',
		total: 'total', sentences: 'sentences', connections: 'connexions', errors: 'erreurs', copy: 'copier', copied: 'copié',
		start: 'début', duration: 'durée', expandAll: 'tout déplier', collapseAll: 'tout replier'
	},
	it: {
		check: 'trace', checkHint: 'Run restituisce, oltre al risultato, ciò che λORM ha fatto per esso (sentence, include, connessioni e tempi): nella scheda trace, in diretta mentre gira',
		empty: 'Esegui la query: il suo trace mostra ciò che λORM ha fatto per essa.', tracing: 'tracciamento…',
		none: 'Questo gateway non ha dato il trace (serve un data-gateway in Rust ≥ 9.15).',
		total: 'totale', sentences: 'sentence', connections: 'connessioni', errors: 'errori', copy: 'copia', copied: 'copiato',
		start: 'inizio', duration: 'durata', expandAll: 'espandi tutto', collapseAll: 'comprimi tutto'
	},
	de: {
		check: 'trace', checkHint: 'Run liefert neben dem Ergebnis, was λORM dafür getan hat (Sentences, Includes, Verbindungen und Zeiten): im Tab trace, live während es läuft',
		empty: 'Führe die Abfrage aus: ihr Trace zeigt, was λORM dafür getan hat.', tracing: 'trace läuft…',
		none: 'Dieses Gateway lieferte keinen Trace (es braucht ein data-gateway in Rust ≥ 9.15).',
		total: 'gesamt', sentences: 'Sentences', connections: 'Verbindungen', errors: 'Fehler', copy: 'kopieren', copied: 'kopiert',
		start: 'Start', duration: 'Dauer', expandAll: 'alle aufklappen', collapseAll: 'alle zuklappen'
	},
	nl: {
		check: 'trace', checkHint: 'Run geeft naast het resultaat terug wat λORM ervoor deed (sentences, includes, verbindingen en tijden): in het tabblad trace, live terwijl het loopt',
		empty: 'Voer de query uit: de trace toont wat λORM ervoor deed.', tracing: 'tracen…',
		none: 'Deze gateway gaf geen trace (er is een data-gateway in Rust ≥ 9.15 nodig).',
		total: 'totaal', sentences: 'sentences', connections: 'verbindingen', errors: 'fouten', copy: 'kopiëren', copied: 'gekopieerd',
		start: 'start', duration: 'duur', expandAll: 'alles uitklappen', collapseAll: 'alles inklappen'
	},
	ca: {
		check: 'trace', checkHint: 'Run retorna, a més del resultat, el que λORM ha fet per a ell (sentències, includes, connexions i temps): a la pestanya trace, en directe mentre s\'executa',
		empty: 'Executa la consulta: el seu trace mostra el que λORM ha fet per a ella.', tracing: 'traçant…',
		none: 'Aquest gateway no ha donat el trace (cal un data-gateway en Rust ≥ 9.15).',
		total: 'total', sentences: 'sentències', connections: 'connexions', errors: 'errors', copy: 'copia', copied: 'copiat',
		start: 'inici', duration: 'durada', expandAll: 'desplega-ho tot', collapseAll: 'plega-ho tot'
	},
	gl: {
		check: 'trace', checkHint: 'Run devolve, ademais do resultado, o que λORM fixo para el (sentenzas, includes, conexións e tempos): na lapela trace, en directo mentres corre',
		empty: 'Executa a consulta: o seu trace mostra o que λORM fixo para ela.', tracing: 'trazando…',
		none: 'Este gateway non deu o trace (precisa un data-gateway en Rust ≥ 9.15).',
		total: 'total', sentences: 'sentenzas', connections: 'conexións', errors: 'erros', copy: 'copiar', copied: 'copiado',
		start: 'inicio', duration: 'duración', expandAll: 'expandir todo', collapseAll: 'contraer todo'
	},
	eu: {
		check: 'trace', checkHint: 'Run-ek, emaitzaz gain, λORM-k horretarako egin zuena itzultzen du (sententziak, include-ak, konexioak eta denborak): trace fitxan, zuzenean exekutatzen den bitartean',
		empty: 'Exekutatu kontsulta: bere trace-ak λORM-k horretarako egin zuena erakusten du.', tracing: 'trazatzen…',
		none: 'Gateway honek ez du trace-a eman (Rust-eko data-gateway ≥ 9.15 behar da).',
		total: 'guztira', sentences: 'sententziak', connections: 'konexioak', errors: 'erroreak', copy: 'kopiatu', copied: 'kopiatuta',
		start: 'hasiera', duration: 'iraupena', expandAll: 'zabaldu dena', collapseAll: 'tolestu dena'
	}
}

export const traceMessagesOf = (locale: string | undefined): TraceMessages => MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
