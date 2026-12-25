import { FileFolder, FileSink, FileSinkPort } from '../application/ports'

/** what the browser lends: the File System Access API where there is (Chrome, Edge, Electron), else a download */
interface Browser {
	showSaveFilePicker?: (options: unknown) => Promise<FileHandle>
	showDirectoryPicker?: (options: unknown) => Promise<{ name: string, getFileHandle: (name: string, options: { create: boolean }) => Promise<FileHandle> }>
	document?: Document
	URL?: typeof URL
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

/** a download at the end: the text kept in memory (a browser without the File System Access API) */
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
			const url = browser.URL!.createObjectURL(blob)
			const link = browser.document!.createElement('a')
			link.href = url
			link.download = name
			link.click()
			setTimeout(() => browser.URL!.revokeObjectURL(url), 1000)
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
 * The files of the browser for "save to file". With the File System Access API (Chrome, Edge, the desktop IDE) the user
 * chooses where and the rows are written as they come (direct: no limit, nothing kept in memory); without it (Firefox,
 * Safari), when its dialog can't be opened, or with downloads, they are kept until the end and downloaded, so the
 * workbench limits them.
 */
export class BrowserFileSinks implements FileSinkPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly browser: Browser = globalThis as unknown as Browser, private readonly downloads = false) {}

	public get direct (): boolean {
		return !this.downloads && typeof this.browser.showSaveFilePicker === 'function'
	}

	public async open (suggestedName: string, gzip: boolean): Promise<FileSink | undefined> {
		if (!this.direct) return downloaded(suggestedName, gzip, this.browser)
		const handle = await ask(() => this.browser.showSaveFilePicker!({ suggestedName, types: TYPES(gzip) }))
		if (handle === 'none') return downloaded(suggestedName, gzip, this.browser)
		return handle && writing(handle, gzip)
	}

	/**
	 * The files of a save in several: a folder chosen once where the browser lets choose one (Chrome, Edge), each file
	 * written in it as it comes; else each one downloaded when it ends (the browser may ask once whether the page can
	 * download several files). undefined with the File System Access API but no folders: each file asks where.
	 */
	public get openFolder (): FileSinkPort['openFolder'] {
		if (!this.direct) return async gzip => this.downloadFolder(gzip)
		if (typeof this.browser.showDirectoryPicker !== 'function') return undefined
		return gzip => this.folder(gzip)
	}

	private downloadFolder (gzip: boolean): FileFolder {
		return { create: async name => downloaded(name, gzip, this.browser) }
	}

	private async folder (gzip: boolean): Promise<FileFolder | undefined> {
		const folder = await ask(() => this.browser.showDirectoryPicker!({ mode: 'readwrite', id: 'lambdaorm-save' }))
		if (folder === 'none') return this.downloadFolder(gzip)
		if (!folder) return undefined
		return { name: folder.name, create: async name => writing(await folder.getFileHandle(name, { create: true }), gzip) }
	}
}
