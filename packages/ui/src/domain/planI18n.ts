import { Locale } from './i18n'

/**
 * The texts of the view Plan of a query (QueryPlanView, docs/METADATA.md): its YAML, its diagram and the detail
 * of a box. λORM's names (sentence, clause, filter, mapping, source, readExp…) are not translated.
 */
export interface PlanMessages {
	yaml: string
	diagram: string
	fields: string
	fit: string
	zoomIn: string
	zoomOut: string
	drawing: string
	detail: string
	chooseNode: string
	onlyPlanForbidden: string
	onlyPlanOlder: string
	metadataFailed: string
	copy: string
	copied: string
	download: string
	fillParameters: string
	fillParametersHint: string
	hint: string
	empty: string
	planAgainHint: string
	planAgain: string
}

const en: PlanMessages = {
	yaml: 'YAML', diagram: 'Diagram', fields: 'fields', fit: 'fit', zoomIn: 'zoom in', zoomOut: 'zoom out', drawing: 'Drawing the plan…',
	detail: 'Detail', chooseNode: 'Choose a box to see its detail.',
	onlyPlanForbidden: '"{name}" has no metadata.read: only the plan is shown (its sentences and sources), not the mapping, the expressions nor the filters of the view.',
	onlyPlanOlder: 'This gateway gives no whole metadata: only the plan is shown (its sentences and sources).',
	metadataFailed: 'The metadata failed: {message}. Only the plan is shown.',
	copy: 'copy', copied: 'copied', download: 'download',
	fillParameters: 'parameters', fillParametersHint: 'Complete the data with the parameters the query asks for',
	hint: 'click: its detail · wheel: zoom · drag: move', empty: 'Write a query: its plan shows what λORM does with it.',
	planAgainHint: 'Ask for the plan again (the query or its data changed elsewhere)',
	planAgain: 'ask again'
}

const MESSAGES: Record<Locale, PlanMessages> = {
	en,
	es: {
		yaml: 'YAML', diagram: 'Diagrama', fields: 'campos', fit: 'ajustar', zoomIn: 'acercar', zoomOut: 'alejar', drawing: 'Dibujando el plan…',
		detail: 'Detalle', chooseNode: 'Elegí una caja para ver su detalle.',
		onlyPlanForbidden: '"{name}" no tiene metadata.read: se muestra solo el plan (sus sentencias y fuentes), no el mapping, las expresiones ni los filtros de la vista.',
		onlyPlanOlder: 'Esta gateway no da la metadata completa: se muestra solo el plan (sus sentencias y fuentes).',
		metadataFailed: 'La metadata falló: {message}. Se muestra solo el plan.',
		copy: 'copiar', copied: 'copiado', download: 'descargar',
		fillParameters: 'parámetros', fillParametersHint: 'Completar los datos con los parámetros que pide la consulta',
		hint: 'clic: su detalle · rueda: zoom · arrastrar: mover', empty: 'Escribí una consulta: su plan muestra lo que λORM hace con ella.',
		planAgainHint: 'Volver a pedir el plan (la consulta o sus datos cambiaron en otro lado)',
		planAgain: 'pedir de nuevo'
	},
	pt: {
		yaml: 'YAML', diagram: 'Diagrama', fields: 'campos', fit: 'ajustar', zoomIn: 'aproximar', zoomOut: 'afastar', drawing: 'Desenhando o plano…',
		detail: 'Detalhe', chooseNode: 'Escolha uma caixa para ver seu detalhe.',
		onlyPlanForbidden: '"{name}" não tem metadata.read: mostra-se só o plano (suas sentenças e fontes), não o mapping, as expressões nem os filtros da view.',
		onlyPlanOlder: 'Este gateway não dá a metadata completa: mostra-se só o plano (suas sentenças e fontes).',
		metadataFailed: 'A metadata falhou: {message}. Mostra-se só o plano.',
		copy: 'copiar', copied: 'copiado', download: 'baixar',
		fillParameters: 'parâmetros', fillParametersHint: 'Completar os dados com os parâmetros que a consulta pede',
		hint: 'clique: seu detalhe · roda: zoom · arrastar: mover', empty: 'Escolha Plan para ver o que o λORM faz com a consulta.',
		planAgainHint: 'Pedir o plano de novo (a consulta ou seus dados mudaram em outro lugar)',
		planAgain: 'pedir de novo'
	},
	fr: {
		yaml: 'YAML', diagram: 'Diagramme', fields: 'champs', fit: 'ajuster', zoomIn: 'agrandir', zoomOut: 'réduire', drawing: 'Dessin du plan…',
		detail: 'Détail', chooseNode: 'Choisissez une boîte pour voir son détail.',
		onlyPlanForbidden: '« {name} » n’a pas metadata.read : seul le plan est affiché (ses sentences et sources), ni le mapping, ni les expressions, ni les filtres de la vue.',
		onlyPlanOlder: 'Cette gateway ne donne pas toute la métadonnée : seul le plan est affiché (ses sentences et sources).',
		metadataFailed: 'La métadonnée a échoué : {message}. Seul le plan est affiché.',
		copy: 'copier', copied: 'copié', download: 'télécharger',
		fillParameters: 'paramètres', fillParametersHint: 'Compléter les données avec les paramètres que demande la requête',
		hint: 'clic : son détail · molette : zoom · glisser : déplacer', empty: 'Choisissez Plan pour voir ce que λORM fait de la requête.',
		planAgainHint: 'Redemander le plan (la requête ou ses données ont changé ailleurs)',
		planAgain: 'redemander'
	},
	it: {
		yaml: 'YAML', diagram: 'Diagramma', fields: 'campi', fit: 'adatta', zoomIn: 'ingrandisci', zoomOut: 'riduci', drawing: 'Disegno del piano…',
		detail: 'Dettaglio', chooseNode: 'Scegli un riquadro per vederne il dettaglio.',
		onlyPlanForbidden: '"{name}" non ha metadata.read: si mostra solo il piano (le sue sentenze e sorgenti), non il mapping, le espressioni né i filtri della vista.',
		onlyPlanOlder: 'Questo gateway non dà tutti i metadati: si mostra solo il piano (le sue sentenze e sorgenti).',
		metadataFailed: 'I metadati sono falliti: {message}. Si mostra solo il piano.',
		copy: 'copia', copied: 'copiato', download: 'scarica',
		fillParameters: 'parametri', fillParametersHint: 'Completare i dati con i parametri che la query chiede',
		hint: 'clic: il suo dettaglio · rotella: zoom · trascina: sposta', empty: 'Scegli Plan per vedere cosa fa λORM con la query.',
		planAgainHint: 'Richiedere di nuovo il piano (la query o i suoi dati sono cambiati altrove)',
		planAgain: 'richiedi'
	},
	de: {
		yaml: 'YAML', diagram: 'Diagramm', fields: 'Felder', fit: 'einpassen', zoomIn: 'vergrößern', zoomOut: 'verkleinern', drawing: 'Der Plan wird gezeichnet…',
		detail: 'Detail', chooseNode: 'Wähle eine Box, um ihr Detail zu sehen.',
		onlyPlanForbidden: '„{name}“ hat kein metadata.read: nur der Plan wird gezeigt (seine Sentences und Quellen), nicht das Mapping, die Ausdrücke oder die Filter der View.',
		onlyPlanOlder: 'Dieses Gateway liefert nicht die ganzen Metadaten: nur der Plan wird gezeigt (seine Sentences und Quellen).',
		metadataFailed: 'Die Metadaten sind fehlgeschlagen: {message}. Nur der Plan wird gezeigt.',
		copy: 'kopieren', copied: 'kopiert', download: 'herunterladen',
		fillParameters: 'Parameter', fillParametersHint: 'Die Daten mit den Parametern ergänzen, die die Abfrage verlangt',
		hint: 'Klick: ihr Detail · Mausrad: Zoom · Ziehen: verschieben', empty: 'Wähle Plan, um zu sehen, was λORM mit der Abfrage macht.',
		planAgainHint: 'Den Plan erneut anfordern (die Abfrage oder ihre Daten haben sich anderswo geändert)',
		planAgain: 'erneut anfordern'
	},
	nl: {
		yaml: 'YAML', diagram: 'Diagram', fields: 'velden', fit: 'passend maken', zoomIn: 'inzoomen', zoomOut: 'uitzoomen', drawing: 'Het plan wordt getekend…',
		detail: 'Detail', chooseNode: 'Kies een vak om het detail te zien.',
		onlyPlanForbidden: '"{name}" heeft geen metadata.read: alleen het plan wordt getoond (de sentences en bronnen), niet de mapping, de expressies of de filters van de view.',
		onlyPlanOlder: 'Deze gateway geeft niet de volledige metadata: alleen het plan wordt getoond (de sentences en bronnen).',
		metadataFailed: 'De metadata is mislukt: {message}. Alleen het plan wordt getoond.',
		copy: 'kopiëren', copied: 'gekopieerd', download: 'downloaden',
		fillParameters: 'parameters', fillParametersHint: 'De gegevens aanvullen met de parameters die de query vraagt',
		hint: 'klik: het detail · scrollwiel: zoom · slepen: verplaatsen', empty: 'Kies Plan om te zien wat λORM met de query doet.',
		planAgainHint: 'Het plan opnieuw opvragen (de query of de gegevens zijn elders gewijzigd)',
		planAgain: 'opnieuw opvragen'
	},
	ca: {
		yaml: 'YAML', diagram: 'Diagrama', fields: 'camps', fit: 'ajustar', zoomIn: 'apropar', zoomOut: 'allunyar', drawing: 'Dibuixant el pla…',
		detail: 'Detall', chooseNode: 'Tria una caixa per veure’n el detall.',
		onlyPlanForbidden: '"{name}" no té metadata.read: només es mostra el pla (les seves sentències i fonts), no el mapping, les expressions ni els filtres de la vista.',
		onlyPlanOlder: 'Aquesta gateway no dona tota la metadata: només es mostra el pla (les seves sentències i fonts).',
		metadataFailed: 'La metadata ha fallat: {message}. Només es mostra el pla.',
		copy: 'copiar', copied: 'copiat', download: 'descarregar',
		fillParameters: 'paràmetres', fillParametersHint: 'Completar les dades amb els paràmetres que demana la consulta',
		hint: 'clic: el seu detall · roda: zoom · arrossegar: moure', empty: 'Tria Plan per veure què fa λORM amb la consulta.',
		planAgainHint: 'Tornar a demanar el pla (la consulta o les seves dades han canviat en un altre lloc)',
		planAgain: 'tornar a demanar'
	},
	gl: {
		yaml: 'YAML', diagram: 'Diagrama', fields: 'campos', fit: 'axustar', zoomIn: 'achegar', zoomOut: 'afastar', drawing: 'Debuxando o plan…',
		detail: 'Detalle', chooseNode: 'Escolle unha caixa para ver o seu detalle.',
		onlyPlanForbidden: '"{name}" non ten metadata.read: só se amosa o plan (as súas sentenzas e fontes), non o mapping, as expresións nin os filtros da vista.',
		onlyPlanOlder: 'Esta gateway non dá toda a metadata: só se amosa o plan (as súas sentenzas e fontes).',
		metadataFailed: 'A metadata fallou: {message}. Só se amosa o plan.',
		copy: 'copiar', copied: 'copiado', download: 'descargar',
		fillParameters: 'parámetros', fillParametersHint: 'Completar os datos cos parámetros que pide a consulta',
		hint: 'clic: o seu detalle · roda: zoom · arrastrar: mover', empty: 'Escolle Plan para ver o que λORM fai coa consulta.',
		planAgainHint: 'Volver pedir o plan (a consulta ou os seus datos cambiaron noutro lado)',
		planAgain: 'volver pedir'
	},
	eu: {
		yaml: 'YAML', diagram: 'Diagrama', fields: 'eremuak', fit: 'egokitu', zoomIn: 'hurbildu', zoomOut: 'urrundu', drawing: 'Plana marrazten…',
		detail: 'Xehetasuna', chooseNode: 'Aukeratu kutxa bat bere xehetasuna ikusteko.',
		onlyPlanForbidden: '"{name}"(e)k ez du metadata.read: plana bakarrik erakusten da (bere sententziak eta iturriak), ez mappinga, ez adierazpenak, ez ikuspegiaren iragazkiak.',
		onlyPlanOlder: 'Gateway honek ez du metadata osoa ematen: plana bakarrik erakusten da (bere sententziak eta iturriak).',
		metadataFailed: 'Metadatak huts egin du: {message}. Plana bakarrik erakusten da.',
		copy: 'kopiatu', copied: 'kopiatuta', download: 'deskargatu',
		fillParameters: 'parametroak', fillParametersHint: 'Datuak osatu kontsultak eskatzen dituen parametroekin',
		hint: 'klik: bere xehetasuna · gurpila: zooma · arrastatu: mugitu', empty: 'Aukeratu Plan λORM-k kontsultarekin zer egiten duen ikusteko.',
		planAgainHint: 'Plana berriro eskatu (kontsulta edo bere datuak beste nonbait aldatu dira)',
		planAgain: 'berriro eskatu'
	}
}

export const planMessagesOf = (locale: string | undefined): PlanMessages => MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
