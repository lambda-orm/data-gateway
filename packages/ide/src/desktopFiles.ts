import type { FileSink, FileSinkPort } from '@lambdaorm/ui'

/** what the preload of the desktop app lends for "save to file…" (packages/ide-desktop/src/preload.cjs) */
interface DesktopSaveFile {
	open (name: string, gzip: boolean): Promise<{ id: string, path: string, name: string } | undefined>
	write (id: string, text: string): Promise<void>
	close (id: string): Promise<void>
	abort (id: string): Promise<void>
}

/**
 * In the desktop app, "save to file…" chooses where with the native dialog and the app writes the file (gzipped when
 * asked) as the rows come: no limit, and the history keeps its whole path. undefined in a browser (the workbench uses
 * the files of the browser, which give only the name).
 */
export const desktopFiles = (bridge = (window as { ideDesktop?: { saveFile?: DesktopSaveFile } }).ideDesktop?.saveFile): FileSinkPort | undefined => {
	if (!bridge) return undefined
	return {
		direct: true,
		open: async (suggestedName: string, gzip: boolean): Promise<FileSink | undefined> => {
			const opened = await bridge.open(suggestedName, gzip)
			if (!opened) return undefined
			return {
				name: opened.name,
				path: opened.path,
				write: text => bridge.write(opened.id, text),
				close: () => bridge.close(opened.id),
				abort: () => bridge.abort(opened.id)
			}
		}
	}
}
