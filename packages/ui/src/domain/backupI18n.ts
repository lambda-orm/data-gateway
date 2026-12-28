import type { BackupState } from './backups'
import { Locale } from './i18n'

/** The texts of the backups of a source (docs/BACKUP.md); {name} is replaced */
export interface BackupMessages extends Record<BackupState, string> {
	title: string
	goTo: string
	noDestination: string
	configure: string
	start: string
	stop: string
	resume: string
	cancel: string
	restore: string
	delete: string
	close: string
	refresh: string
	restores: string
	none: string
	started: string
	state: string
	progress: string
	size: string
	rows: string
	notConsistent: string
	warnings: string
	cancelNote: string
	deleteNote: string
	restoreTitle: string
	target: string
	replace: string
	replaceNote: string
	needsDestructive: string
	forbidden: string
	stageNote: string
	/** a source of the stage that has no backup */
	skipped: string
	ofStage: string
}

const ORDER: Locale[] = ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']

const ROWS: [keyof BackupMessages, ...string[]][] = [
	['title', 'Backups', 'Backups', 'Backups', 'Sauvegardes', 'Backup', 'Backups', 'Back-ups', 'Còpies de seguretat', 'Copias de seguridade', 'Babeskopiak'],
	['goTo', 'They go to {place}', 'Van a {place}', 'Vão para {place}', 'Elles vont dans {place}', 'Vanno in {place}', 'Sie gehen nach {place}', 'Ze gaan naar {place}', 'Van a {place}', 'Van a {place}', 'Hona doaz: {place}'],
	['noDestination', 'The connection of this source doesn’t say where its backups go.', 'La conexión de este source no dice a dónde van sus backups.', 'A conexão deste source não diz para onde vão seus backups.', 'La connexion de ce source ne dit pas où vont ses sauvegardes.', 'La connessione di questo source non dice dove vanno i suoi backup.', 'Die Verbindung dieses Source sagt nicht, wohin seine Backups gehen.', 'De verbinding van deze source zegt niet waar de back-ups heen gaan.', 'La connexió d’aquest source no diu on van les seves còpies.', 'A conexión deste source non di onde van as súas copias.', 'Source honen konexioak ez du esaten nora doazen bere babeskopiak.'],
	['configure', 'Set where they go', 'Definir a dónde van', 'Definir para onde vão', 'Définir où elles vont', 'Definisci dove vanno', 'Ziel festlegen', 'Bestemming instellen', 'Definir on van', 'Definir onde van', 'Zehaztu nora doazen'],
	['start', 'Back up now', 'Hacer un backup', 'Fazer backup', 'Sauvegarder', 'Esegui backup', 'Jetzt sichern', 'Nu back-up maken', 'Fer una còpia', 'Facer unha copia', 'Egin babeskopia'],
	['stop', 'Stop', 'Detener', 'Parar', 'Arrêter', 'Ferma', 'Anhalten', 'Stoppen', 'Atura', 'Deter', 'Gelditu'],
	['resume', 'Resume', 'Reanudar', 'Retomar', 'Reprendre', 'Riprendi', 'Fortsetzen', 'Hervatten', 'Reprèn', 'Retomar', 'Berrekin'],
	['cancel', 'Cancel', 'Cancelar', 'Cancelar', 'Annuler', 'Annulla', 'Abbrechen', 'Annuleren', 'Cancel·la', 'Cancelar', 'Utzi'],
	['restore', 'Restore', 'Restaurar', 'Restaurar', 'Restaurer', 'Ripristina', 'Wiederherstellen', 'Herstellen', 'Restaura', 'Restaurar', 'Berreskuratu'],
	['delete', 'Delete', 'Borrar', 'Excluir', 'Supprimer', 'Elimina', 'Löschen', 'Verwijderen', 'Esborra', 'Borrar', 'Ezabatu'],
	['close', 'Close', 'Cerrar', 'Fechar', 'Fermer', 'Chiudi', 'Schließen', 'Sluiten', 'Tanca', 'Pechar', 'Itxi'],
	['refresh', 'Refresh', 'Actualizar', 'Atualizar', 'Actualiser', 'Aggiorna', 'Aktualisieren', 'Vernieuwen', 'Actualitza', 'Actualizar', 'Freskatu'],
	['restores', 'Restores', 'Restauraciones', 'Restaurações', 'Restaurations', 'Ripristini', 'Wiederherstellungen', 'Herstelacties', 'Restauracions', 'Restauracións', 'Berreskuratzeak'],
	['none', 'There are no backups yet.', 'Todavía no hay backups.', 'Ainda não há backups.', 'Pas encore de sauvegardes.', 'Non ci sono ancora backup.', 'Noch keine Backups.', 'Er zijn nog geen back-ups.', 'Encara no hi ha còpies.', 'Aínda non hai copias.', 'Oraindik ez dago babeskopiarik.'],
	['started', 'Started', 'Comenzó', 'Início', 'Début', 'Inizio', 'Beginn', 'Gestart', 'Inici', 'Comezo', 'Hasiera'],
	['state', 'State', 'Estado', 'Estado', 'État', 'Stato', 'Status', 'Status', 'Estat', 'Estado', 'Egoera'],
	['progress', 'Tables', 'Tablas', 'Tabelas', 'Tables', 'Tabelle', 'Tabellen', 'Tabellen', 'Taules', 'Táboas', 'Taulak'],
	['size', 'Size', 'Tamaño', 'Tamanho', 'Taille', 'Dimensione', 'Größe', 'Grootte', 'Mida', 'Tamaño', 'Tamaina'],
	['rows', 'Rows', 'Filas', 'Linhas', 'Lignes', 'Righe', 'Zeilen', 'Rijen', 'Files', 'Filas', 'Errenkadak'],
	['notConsistent', 'not of one instant', 'no es de un mismo instante', 'não é de um mesmo instante', 'pas d’un même instant', 'non di uno stesso istante', 'nicht von einem Zeitpunkt', 'niet van één moment', 'no és d’un mateix instant', 'non é dun mesmo instante', 'ez da une berekoa'],
	['warnings', 'Warnings', 'Avisos', 'Avisos', 'Avertissements', 'Avvisi', 'Warnungen', 'Waarschuwingen', 'Avisos', 'Avisos', 'Abisuak'],
	['cancelNote', 'What it has copied so far is deleted. To go on later, stop it instead.', 'Se borra lo que copió hasta ahora. Para seguir más tarde, detenelo.', 'O que foi copiado até agora é excluído. Para continuar depois, pare-o.', 'Ce qui a été copié est supprimé. Pour continuer plus tard, arrêtez-la plutôt.', 'Ciò che è stato copiato viene eliminato. Per continuare più tardi, fermalo.', 'Das bisher Kopierte wird gelöscht. Um später fortzufahren, halte es an.', 'Wat al gekopieerd is, wordt verwijderd. Stop hem om later verder te gaan.', 'S’esborra el que s’ha copiat fins ara. Per seguir més tard, atura-la.', 'Bórrase o copiado ata agora. Para seguir máis tarde, detena.', 'Orain arte kopiatutakoa ezabatzen da. Geroago jarraitzeko, gelditu.'],
	['deleteNote', 'The backup of {when} is deleted from where it is kept. It can’t be undone.', 'Se borra el backup del {when} de donde está guardado. No se puede deshacer.', 'O backup de {when} é excluído de onde está guardado. Não pode ser desfeito.', 'La sauvegarde du {when} est supprimée de son emplacement. C’est irréversible.', 'Il backup del {when} viene eliminato da dove è conservato. Non si può annullare.', 'Das Backup vom {when} wird am Speicherort gelöscht. Das lässt sich nicht rückgängig machen.', 'De back-up van {when} wordt verwijderd. Dit kan niet ongedaan worden gemaakt.', 'S’esborra la còpia del {when} d’on està desada. No es pot desfer.', 'Bórrase a copia do {when} de onde está gardada. Non se pode desfacer.', '{when}(e)ko babeskopia ezabatzen da gordeta dagoen lekutik. Ezin da desegin.'],
	['restoreTitle', 'Restore the backup of {when}', 'Restaurar el backup del {when}', 'Restaurar o backup de {when}', 'Restaurer la sauvegarde du {when}', 'Ripristina il backup del {when}', 'Backup vom {when} wiederherstellen', 'Back-up van {when} herstellen', 'Restaurar la còpia del {when}', 'Restaurar a copia do {when}', 'Berreskuratu {when}(e)ko babeskopia'],
	['target', 'In the source', 'En el source', 'No source', 'Dans le source', 'Nel source', 'In den Source', 'In de source', 'Al source', 'No source', 'Source honetan'],
	['replace', 'Replace the tables it already has', 'Reemplazar las tablas que ya tiene', 'Substituir as tabelas que já tem', 'Remplacer les tables existantes', 'Sostituisci le tabelle esistenti', 'Vorhandene Tabellen ersetzen', 'Bestaande tabellen vervangen', 'Reemplaça les taules que ja té', 'Substituír as táboas que xa ten', 'Ordeztu dituen taulak'],
	['replaceNote', 'The tables of the backup that {source} has are dropped, with their data of now.', 'Las tablas del backup que {source} ya tiene se borran, con sus datos de ahora.', 'As tabelas do backup que {source} já tem são excluídas, com seus dados atuais.', 'Les tables de la sauvegarde présentes dans {source} sont supprimées, avec leurs données actuelles.', 'Le tabelle del backup presenti in {source} vengono eliminate, con i dati attuali.', 'Die Tabellen des Backups, die {source} hat, werden mit ihren jetzigen Daten gelöscht.', 'De tabellen van de back-up die {source} heeft, worden met hun huidige gegevens verwijderd.', 'Les taules de la còpia que {source} ja té s’esborren, amb les dades d’ara.', 'As táboas da copia que {source} xa ten bórranse, cos seus datos de agora.', '{source}(e)k dituen babeskopiako taulak ezabatzen dira, oraingo datuekin.'],
	['needsDestructive', 'Needs the permission destructive.', 'Necesita el permiso destructive.', 'Requer a permissão destructive.', 'Nécessite la permission destructive.', 'Richiede il permesso destructive.', 'Benötigt die Berechtigung destructive.', 'Vereist de machtiging destructive.', 'Necessita el permís destructive.', 'Precisa o permiso destructive.', 'destructive baimena behar du.'],
	['forbidden', 'Your role can’t see the backups: it needs the permission backup.', 'Tu rol no puede ver los backups: necesita el permiso backup.', 'Seu papel não pode ver os backups: requer a permissão backup.', 'Votre rôle ne peut pas voir les sauvegardes : il faut la permission backup.', 'Il tuo ruolo non può vedere i backup: serve il permesso backup.', 'Deine Rolle kann die Backups nicht sehen: Sie braucht die Berechtigung backup.', 'Je rol kan de back-ups niet zien: de machtiging backup is nodig.', 'El teu rol no pot veure les còpies: necessita el permís backup.', 'O teu rol non pode ver as copias: precisa o permiso backup.', 'Zure rolak ezin ditu babeskopiak ikusi: backup baimena behar du.'],
	['stageNote', 'All the sources of the stage, at once.', 'Todos los sources del stage, a la vez.', 'Todos os sources do stage, ao mesmo tempo.', 'Tous les sources du stage, en même temps.', 'Tutti i source dello stage, insieme.', 'Alle Sources des Stage, gleichzeitig.', 'Alle sources van de stage, tegelijk.', 'Tots els sources de l’stage, alhora.', 'Todos os sources do stage, á vez.', 'Stagearen source guztiak, batera.'],
	['skipped', 'not copied', 'no se copia', 'não é copiado', 'non copié', 'non copiato', 'nicht kopiert', 'niet gekopieerd', 'no es copia', 'non se copia', 'ez da kopiatzen'],
	['ofStage', 'of the stage {name}', 'del stage {name}', 'do stage {name}', 'du stage {name}', 'dello stage {name}', 'vom Stage {name}', 'van de stage {name}', 'de l’stage {name}', 'do stage {name}', '{name} stagearena'],
	['running', 'running', 'en curso', 'em andamento', 'en cours', 'in corso', 'läuft', 'bezig', 'en curs', 'en curso', 'martxan'],
	['stopping', 'stopping…', 'deteniéndose…', 'parando…', 'arrêt en cours…', 'in arresto…', 'hält an…', 'stopt…', 'aturant-se…', 'deténdose…', 'gelditzen…'],
	['stopped', 'stopped', 'detenido', 'parado', 'arrêtée', 'fermato', 'angehalten', 'gestopt', 'aturada', 'detida', 'geldituta'],
	['cancelling', 'cancelling…', 'cancelándose…', 'cancelando…', 'annulation…', 'annullamento…', 'wird abgebrochen…', 'annuleert…', 'cancel·lant-se…', 'cancelándose…', 'bertan behera uzten…'],
	['cancelled', 'cancelled', 'cancelado', 'cancelado', 'annulée', 'annullato', 'abgebrochen', 'geannuleerd', 'cancel·lada', 'cancelada', 'bertan behera'],
	['completed', 'completed', 'completo', 'concluído', 'terminée', 'completato', 'abgeschlossen', 'voltooid', 'completa', 'completa', 'osatuta'],
	['failed', 'failed', 'falló', 'falhou', 'échouée', 'non riuscito', 'fehlgeschlagen', 'mislukt', 'ha fallat', 'fallou', 'huts egin du']
]

const BY_LOCALE = Object.fromEntries(ORDER.map((locale, i) => [locale, Object.fromEntries(ROWS.map(row => [row[0], row[i + 1]]))])) as unknown as Record<Locale, BackupMessages>

export const backupMessagesOf = (locale: string | undefined): BackupMessages =>
	BY_LOCALE[locale as Locale] ?? BY_LOCALE[(locale ?? '').slice(0, 2) as Locale] ?? BY_LOCALE.en
