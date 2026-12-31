import type { Locale } from '@lambdaorm/ui'

/** The texts of the dashboards, in the languages of the IDE, in this order */
const ORDER = ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu'] as const
const ROWS = {
	dashboards: ['Dashboards', 'Dashboards', 'Dashboards', 'Tableaux de bord', 'Dashboard', 'Dashboards', 'Dashboards', 'Dashboards', 'Dashboards', 'Dashboardak'],
	overview: ['Overview', 'Vista general', 'Visão geral', 'Vue d’ensemble', 'Panoramica', 'Übersicht', 'Overzicht', 'Vista general', 'Vista xeral', 'Ikuspegi orokorra'],
	find: ['Find in the diagram', 'Buscar en el diagrama', 'Procurar no diagrama', 'Chercher dans le diagramme', 'Cerca nel diagramma', 'Im Diagramm suchen', 'Zoeken in het diagram', 'Cerca al diagrama', 'Buscar no diagrama', 'Bilatu diagraman'],
	refresh: ['Read it again', 'Volver a leer', 'Ler de novo', 'Relire', 'Rileggi', 'Neu lesen', 'Opnieuw lezen', 'Torna a llegir', 'Ler de novo', 'Irakurri berriro'],
	none: ['There are no connections yet. Add one with the + of the bar.', 'Todavía no hay conexiones. Agrega una con el + de la barra.', 'Ainda não há conexões. Adicione uma com o + da barra.', 'Il n’y a pas encore de connexion. Ajoutez-en une avec le + de la barre.', 'Non ci sono ancora connessioni. Aggiungine una con il + della barra.', 'Es gibt noch keine Verbindungen. Fügen Sie eine mit dem + der Leiste hinzu.', 'Er zijn nog geen verbindingen. Voeg er een toe met de + van de balk.', 'Encara no hi ha connexions. Afegeix-ne una amb el + de la barra.', 'Aínda non hai conexións. Engade unha co + da barra.', 'Oraindik ez dago konexiorik. Gehitu bat barrako + botoiarekin.'],
	connection: ['Connection', 'Conexión', 'Conexão', 'Connexion', 'Connessione', 'Verbindung', 'Verbinding', 'Connexió', 'Conexión', 'Konexioa'],
	schema: ['Schema', 'Esquema', 'Esquema', 'Schéma', 'Schema', 'Schema', 'Schema', 'Esquema', 'Esquema', 'Eskema'],
	schemas: ['Schemas', 'Esquemas', 'Esquemas', 'Schémas', 'Schemi', 'Schemas', 'Schema’s', 'Esquemes', 'Esquemas', 'Eskemak'],
	status: ['Status', 'Estado', 'Estado', 'État', 'Stato', 'Zustand', 'Status', 'Estat', 'Estado', 'Egoera'],
	connected: ['Connected', 'Conectado', 'Conectado', 'Connecté', 'Connesso', 'Verbunden', 'Verbonden', 'Connectat', 'Conectado', 'Konektatuta'],
	notConnected: ['Not connected', 'Sin conectar', 'Sem conexão', 'Non connecté', 'Non connesso', 'Nicht verbunden', 'Niet verbonden', 'Sense connectar', 'Sen conectar', 'Konektatu gabe'],
	reading: ['Reading…', 'Leyendo…', 'Lendo…', 'Lecture…', 'Lettura…', 'Wird gelesen…', 'Lezen…', 'Llegint…', 'Lendo…', 'Irakurtzen…'],
	ready: ['Ready', 'Listo', 'Pronto', 'Prêt', 'Pronto', 'Bereit', 'Gereed', 'A punt', 'Listo', 'Prest'],
	address: ['Address', 'Dirección', 'Endereço', 'Adresse', 'Indirizzo', 'Adresse', 'Adres', 'Adreça', 'Enderezo', 'Helbidea'],
	version: ['Gateway version', 'Versión del gateway', 'Versão do gateway', 'Version de la gateway', 'Versione del gateway', 'Version des Gateways', 'Versie van de gateway', 'Versió del gateway', 'Versión do gateway', 'Gatewayaren bertsioa'],
	running: ['Running for', 'En marcha desde hace', 'Em execução há', 'En marche depuis', 'In funzione da', 'Läuft seit', 'Actief sinds', 'En marxa des de fa', 'En marcha desde hai', 'Martxan'],
	user: ['User', 'Usuario', 'Usuário', 'Utilisateur', 'Utente', 'Benutzer', 'Gebruiker', 'Usuari', 'Usuario', 'Erabiltzailea'],
	roles: ['Roles', 'Roles', 'Papéis', 'Rôles', 'Ruoli', 'Rollen', 'Rollen', 'Rols', 'Roles', 'Rolak'],
	configuration: ['Configuration', 'Configuración', 'Configuração', 'Configuration', 'Configurazione', 'Konfiguration', 'Configuratie', 'Configuració', 'Configuración', 'Konfigurazioa'],
	ownFile: ['its own file', 'su propio archivo', 'o seu próprio arquivo', 'son propre fichier', 'il suo file', 'seine eigene Datei', 'eigen bestand', 'el seu propi fitxer', 'o seu propio ficheiro', 'bere fitxategia'],
	repositoryCopy: ['Started with its local copy, not with the repository.', 'Arrancó con su copia local, no con el repositorio.', 'Iniciou com a cópia local, não com o repositório.', 'Démarrée avec sa copie locale, pas avec le dépôt.', 'Avviato con la copia locale, non con il repository.', 'Mit der lokalen Kopie gestartet, nicht mit dem Repository.', 'Gestart met de lokale kopie, niet met de repository.', 'Ha arrencat amb la còpia local, no amb el repositori.', 'Arrincou coa copia local, non co repositorio.', 'Tokiko kopiarekin abiatu da, ez biltegiarekin.'],
	interfaces: ['Interfaces', 'Interfaces', 'Interfaces', 'Interfaces', 'Interfacce', 'Schnittstellen', 'Interfaces', 'Interfícies', 'Interfaces', 'Interfazeak'],
	since: ['Since', 'Desde', 'Desde', 'Depuis', 'Dal', 'Seit', 'Sinds', 'Des de', 'Desde', 'Noiztik'],
	restarts: ['Restarts', 'Reinicios', 'Reinícios', 'Redémarrages', 'Riavvii', 'Neustarts', 'Herstarts', 'Reinicis', 'Reinicios', 'Berrabiarazteak'],
	entities: ['Entities', 'Entidades', 'Entidades', 'Entités', 'Entità', 'Entitäten', 'Entiteiten', 'Entitats', 'Entidades', 'Entitateak'],
	view: ['View and role', 'Vista y rol', 'Vista e papel', 'Vue et rôle', 'Vista e ruolo', 'View und Rolle', 'View en rol', 'Vista i rol', 'Vista e rol', 'Bista eta rola'],
	byDefault: ['default', 'por defecto', 'padrão', 'par défaut', 'predefinito', 'Standard', 'standaard', 'per defecte', 'por defecto', 'lehenetsia'],
	defaultStage: ['The one used when none is chosen', 'El que se usa si no se elige otro', 'O usado quando nenhum é escolhido', 'Celui utilisé si aucun n’est choisi', 'Quello usato se non se ne sceglie uno', 'Wird verwendet, wenn keiner gewählt ist', 'Wordt gebruikt als er geen is gekozen', 'El que s’usa si no se’n tria cap', 'O que se usa se non se escolle outro', 'Besterik aukeratu ezean erabiltzen dena'],
	order: ['For each entity, the first source whose condition is true.', 'Para cada entidad, el primer source cuya condición se cumple.', 'Para cada entidade, o primeiro source cuja condição é verdadeira.', 'Pour chaque entité, le premier source dont la condition est vraie.', 'Per ogni entità, il primo source la cui condizione è vera.', 'Für jede Entität der erste Source, dessen Bedingung zutrifft.', 'Voor elke entiteit de eerste source waarvan de voorwaarde klopt.', 'Per a cada entitat, el primer source amb la condició certa.', 'Para cada entidade, o primeiro source cuxa condición se cumpre.', 'Entitate bakoitzerako, baldintza betetzen duen lehen sourcea.'],
	always: ['Without a condition: all that reaches it', 'Sin condición: todo lo que le llega', 'Sem condição: tudo o que lhe chega', 'Sans condition : tout ce qui lui arrive', 'Senza condizione: tutto ciò che gli arriva', 'Ohne Bedingung: alles, was ankommt', 'Zonder voorwaarde: alles wat er komt', 'Sense condició: tot el que li arriba', 'Sen condición: todo o que lle chega', 'Baldintzarik gabe: iristen zaion guztia'],
	unrouted: ['Entities without a source', 'Entidades sin source', 'Entidades sem source', 'Entités sans source', 'Entità senza source', 'Entitäten ohne Source', 'Entiteiten zonder source', 'Entitats sense source', 'Entidades sen source', 'Sourcerik gabeko entitateak'],
	engine: ['Engine', 'Motor', 'Motor', 'Moteur', 'Motore', 'Engine', 'Engine', 'Motor', 'Motor', 'Motorra'],
	usedIn: ['In its stages', 'En sus stages', 'Nos seus stages', 'Dans ses stages', 'Nei suoi stage', 'In seinen Stages', 'In zijn stages', 'Als seus stages', 'Nos seus stages', 'Bere stageetan'],
	can: ['What it can do', 'Qué admite', 'O que admite', 'Ce qu’il permet', 'Cosa consente', 'Was es kann', 'Wat het kan', 'Què admet', 'Que admite', 'Zer onartzen duen'],
	transactions: ['transactions', 'transacciones', 'transações', 'transactions', 'transazioni', 'Transaktionen', 'transacties', 'transaccions', 'transaccións', 'transakzioak'],
	locks: ['locks', 'bloqueos', 'bloqueios', 'verrous', 'blocchi', 'Sperren', 'vergrendeling', 'bloquejos', 'bloqueos', 'blokeoak'],
	joins: ['joins', 'joins', 'joins', 'jointures', 'join', 'Joins', 'joins', 'joins', 'joins', 'joinak'],
	sequences: ['sequences', 'secuencias', 'sequências', 'séquences', 'sequenze', 'Sequenzen', 'sequenties', 'seqüències', 'secuencias', 'sekuentziak'],
	database: ['Connection to the database', 'Conexión con la base', 'Conexão com o banco', 'Connexion à la base', 'Connessione al database', 'Verbindung zur Datenbank', 'Verbinding met de database', 'Connexió amb la base', 'Conexión coa base', 'Datu-basearekiko konexioa'],
	check: ['Check', 'Comprobar', 'Verificar', 'Vérifier', 'Verifica', 'Prüfen', 'Controleren', 'Comprova', 'Comprobar', 'Egiaztatu'],
	checking: ['Checking…', 'Comprobando…', 'Verificando…', 'Vérification…', 'Verifica…', 'Wird geprüft…', 'Controleren…', 'Comprovant…', 'Comprobando…', 'Egiaztatzen…'],
	answers: ['answers in {ms} ms', 'responde en {ms} ms', 'responde em {ms} ms', 'répond en {ms} ms', 'risponde in {ms} ms', 'antwortet in {ms} ms', 'antwoordt in {ms} ms', 'respon en {ms} ms', 'responde en {ms} ms', '{ms} ms-tan erantzuten du'],
	openConnection: ['Open the connection', 'Abrir la conexión', 'Abrir a conexão', 'Ouvrir la connexion', 'Apri la connessione', 'Verbindung öffnen', 'Verbinding openen', 'Obre la connexió', 'Abrir a conexión', 'Ireki konexioa']
} satisfies Record<string, readonly [string, string, string, string, string, string, string, string, string, string]>

export type DashboardsTexts = Record<keyof typeof ROWS, string>
export const dashboardsTextsOf = (locale: Locale): DashboardsTexts => {
	const i = Math.max(0, ORDER.indexOf(locale as typeof ORDER[number]))
	return Object.fromEntries(Object.entries(ROWS).map(([key, row]) => [key, row[i]])) as DashboardsTexts
}
