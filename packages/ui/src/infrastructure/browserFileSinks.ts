import { FileFolder, FileSink, FileSinkPort } from '../application/ports'

/** what the browser lends: the File System Access API where there is (Chrome, Edge, Electron), else a download */
interface Browser {
	showSaveFilePicker?: (options: unknown) => Promise<FileHandle>
	showDirectoryPicker?: (options: unknown) => Promise<{ name: string, getFileHandle: (name: string, options: { create: boolean }) => Promise<FileHandle> }>
	document?: Document
	URL?: typeof URL
	navigator?: { storage?: { getDirectory?: () => Promise<FileSystemDirectoryHandle> } }
}

interface FileHandle { name: string, createWritable: () => Promise<WritableFile> }

/** the writable of a file handle (FileSystemWritableFileStream): close() writes it, abort() leaves the file as it was */
interface WritableFile extends WritableStream<Uint8Array> {
	write (data: Uint8Array | string): Promise<void>
	close (): Promise<void>
	abort (): Promise<void>
}

const TYPES = (gzip: boolean) => [gzip
	? { description: 'JSON Lines (gzip)', accept: { 'application/gzip': ['.gz'] } }
	: { description: 'JSON Lines', accept: { 'application/x-ndjson': ['.jsonl', '.ndjson'] } }]

/** text to the file through gzip: the compressed bytes go to the file as they come out */
const gzipped = (name: string, file: WritableFile): FileSink => {
	const gzip = new CompressionStream('gzip')
	const piped = gzip.readable.pipeTo(file)
	const writer = gzip.writable.getWriter()
	const encoder = new TextEncoder()
	return {
		name,
		write: async text => {
			await writer.ready
			await writer.write(encoder.encode(text))
		},
		close: async () => {
			await writer.close()
			await piped
		},
		abort: async () => {
			await writer.abort().catch(() => undefined)
			await piped.catch(() => undefined)
		}
	}
}

/** a file handle written as it comes (gzipped when asked) */
const writing = async (handle: FileHandle, gzip: boolean): Promise<FileSink> => {
	const file = await handle.createWritable()
	if (gzip) return gzipped(handle.name, file)
	return { name: handle.name, write: text => file.write(text), close: () => file.close(), abort: () => file.abort() }
}

/** gives the browser a file to download; its content is let go after a while */
const download = (name: string, content: Blob, browser: Browser, keptMs: number, after?: () => void): void => {
	const url = browser.URL!.createObjectURL(content)
	const link = browser.document!.createElement('a')
	link.href = url
	link.download = name
	link.click()
	setTimeout(() => { browser.URL!.revokeObjectURL(url); after?.() }, keptMs)
}

/** the folder, in the private disk of the page (OPFS), of the files being written until they are downloaded */
const SPOOL = 'lambdaorm-save'
/** how long a file stays there once it ended: the browser copies it to the downloads meanwhile */
const SPOOL_MS = 10 * 60 * 1000

const spoolFolder = async (browser: Browser): Promise<FileSystemDirectoryHandle> =>
	(await browser.navigator!.storage!.getDirectory!()).getDirectoryHandle(SPOOL, { create: true })

const canSpool = (browser: Browser): boolean => typeof browser.navigator?.storage?.getDirectory === 'function'

/** removes what a closed page left there (a file being written is locked: it stays) */
export const cleanSpool = async (browser: Browser = globalThis as unknown as Browser): Promise<void> => {
	if (!canSpool(browser)) return
	try {
		const folder = await spoolFolder(browser)
		const names: string[] = []
		for await (const [name, handle] of (folder as any).entries()) {
			if (Date.now() - (await handle.getFile()).lastModified > SPOOL_MS) names.push(name)
		}
		for (const name of names) await folder.removeEntry(name).catch(() => undefined)
	} catch { /* a private window without it: nothing was left */ }
}

/** a download at the end, its rows written meanwhile to the private disk of the page: nothing kept in memory */
const spooled = async (name: string, gzip: boolean, browser: Browser): Promise<FileSink> => {
	const folder = await spoolFolder(browser)
	const own = `${Date.now()}-${Math.random().toString(36).slice(2)}-${name}`
	const remove = () => { folder.removeEntry(own).catch(() => undefined) }
	const handle = await folder.getFileHandle(own, { create: true })
	let sink: FileSink
	try {
		sink = await writing(handle as unknown as FileHandle, gzip)
	} catch (error) {
		remove()
		throw error
	}
	return {
		name,
		write: text => sink.write(text),
		close: async () => {
			await sink.close()
			download(name, await handle.getFile(), browser, SPOOL_MS, remove)
		},
		abort: async () => {
			await sink.abort()
			remove()
		}
	}
}

/** a download: by the private disk of the page, or by the memory where there isn't one */
const toDownloads = async (name: string, gzip: boolean, browser: Browser): Promise<FileSink> => {
	if (canSpool(browser)) {
		try { return await spooled(name, gzip, browser) } catch { /* a private window, an older Safari: in memory */ }
	}
	return downloaded(name, gzip, browser)
}

/** a download at the end: the text kept in memory (a browser that lends no disk) */
const downloaded = (name: string, gzip: boolean, browser: Browser): FileSink => {
	let parts: string[] = []
	return {
		name,
		inMemory: true,
		write: async text => { parts.push(text) },
		close: async () => {
			let blob = new Blob(parts, { type: gzip ? 'application/gzip' : 'application/x-ndjson' })
			parts = []
			if (gzip) blob = await new Response(new Response(blob).body!.pipeThrough(new CompressionStream('gzip'))).blob()
			download(name, blob, browser, 1000)
		},
		abort: async () => { parts = [] }
	}
}

/** sooner than this nobody closed a dialog: it never opened (a Linux without its portal, a policy of the browser) */
const NOT_OPENED_MS = 300

/**
 * Asks with a dialog of the browser: what was chosen; undefined, cancelled; 'none', the browser didn't open it (it says
 * it with the same AbortError as a cancel, but at once)
 */
const ask = async <T>(open: () => Promise<T>): Promise<T | undefined | 'none'> => {
	const from = Date.now()
	try {
		return await open()
	} catch (error: any) {
		if (error?.name === 'SecurityError' || error?.name === 'NotAllowedError') return 'none'
		if (error?.name !== 'AbortError') throw error
		return Date.now() - from < NOT_OPENED_MS ? 'none' : undefined
	}
}

/**
 * The files of the browser for "save to file". With downloads, each file goes to the downloads of the browser when it
 * ends, without asking; else, with the File System Access API (Chrome, Edge), the user chooses where. Both write the rows
 * to the disk as they come (direct: no limit). Only where the browser lends no disk they are kept in memory until the
 * end, so the workbench limits them.
 */
export class BrowserFileSinks implements FileSinkPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly browser: Browser = globalThis as unknown as Browser, private readonly downloads = false) {}

	/** the browser can ask for the file */
	public get asks (): boolean {
		return !this.downloads && typeof this.browser.showSaveFilePicker === 'function'
	}

	public get direct (): boolean {
		return this.asks || canSpool(this.browser)
	}

	public async open (suggestedName: string, gzip: boolean): Promise<FileSink | undefined> {
		if (!this.asks) return toDownloads(suggestedName, gzip, this.browser)
		const handle = await ask(() => this.browser.showSaveFilePicker!({ suggestedName, types: TYPES(gzip) }))
		if (handle === 'none') return toDownloads(suggestedName, gzip, this.browser)
		return handle && writing(handle, gzip)
	}

	/**
	 * The files of a save in several: a folder chosen once where the browser lets choose one (Chrome, Edge), each file
	 * written in it as it comes; else each one downloaded when it ends (the browser may ask once whether the page can
	 * download several files). undefined with the File System Access API but no folders: each file asks where.
	 */
	public get openFolder (): FileSinkPort['openFolder'] {
		if (!this.asks) return async gzip => this.downloadFolder(gzip)
		if (typeof this.browser.showDirectoryPicker !== 'function') return undefined
		return gzip => this.folder(gzip)
	}

	private downloadFolder (gzip: boolean): FileFolder {
		return { create: name => toDownloads(name, gzip, this.browser) }
	}

	private async folder (gzip: boolean): Promise<FileFolder | undefined> {
		const folder = await ask(() => this.browser.showDirectoryPicker!({ mode: 'readwrite', id: 'lambdaorm-save' }))
		if (folder === 'none') return this.downloadFolder(gzip)
		if (!folder) return undefined
		return { name: folder.name, create: async name => writing(await folder.getFileHandle(name, { create: true }), gzip) }
	}
}
