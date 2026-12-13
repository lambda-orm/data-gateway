import type { FileFolder, FileSink, FileSinkPort } from '@lambdaorm/ui'

/** what the preload of the desktop app lends for "save to file…" (packages/ide-desktop/src/preload.cjs) */
interface DesktopSaveFile {
	open (name: string, gzip: boolean): Promise<{ id: string, path: string, name: string } | undefined>
	/** a save in several files: a folder chosen once (an app older than it has none: each file asks where) */
	openFolder? (): Promise<{ id: string, path: string, name: string } | undefined>
	openIn? (folder: string, name: string, gzip: boolean): Promise<{ id: string, path: string, name: string }>
	write (id: string, text: string): Promise<void>
	close (id: string): Promise<void>
	abort (id: string): Promise<void>
}

/**
 * In the desktop app, "save to file…" chooses where with the native dialog (a folder, for a save in several files) and
 * the app writes the file (gzipped when asked) as the rows come: no limit, and the history keeps its whole path.
 * undefined in a browser (the workbench uses the files of the browser, which give only the name).
 */
export const desktopFiles = (bridge = (window as { ideDesktop?: { saveFile?: DesktopSaveFile } }).ideDesktop?.saveFile): FileSinkPort | undefined => {
	if (!bridge) return undefined
	const sink = (opened: { id: string, path: string, name: string }): FileSink => ({
		name: opened.name,
		path: opened.path,
		write: text => bridge.write(opened.id, text),
		close: () => bridge.close(opened.id),
		abort: () => bridge.abort(opened.id)
	})
	const { openFolder, openIn } = bridge
	return {
		direct: true,
		open: async (suggestedName: string, gzip: boolean): Promise<FileSink | undefined> => {
			const opened = await bridge.open(suggestedName, gzip)
			return opened ? sink(opened) : undefined
		},
		...(openFolder && openIn
			? {
				openFolder: async (): Promise<FileFolder | undefined> => {
					const folder = await openFolder()
					if (!folder) return undefined
					return { name: folder.name, path: folder.path, create: async (name, gzip) => sink(await openIn(folder.id, name, gzip)) }
				}
			}
			: {})
	}
}
