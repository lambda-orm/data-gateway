// The files the page saves a result to ("save to file…" of the workbench, JSON Lines): opened here at the path the
// user chose in the native dialog (the page never gives a path, only the id of one opened), written as the page
// sends its text, gzipped when asked. close() ends it; abort() ends it and removes it.
import crypto from 'node:crypto'
import fs from 'node:fs'
import zlib from 'node:zlib'

export class FileSaves {
	#files = new Map()

	/** opens the file at path (made empty): its id */
	open (path, gzip) {
		const file = fs.createWriteStream(path)
		const zip = gzip ? zlib.createGzip({ level: 6 }) : undefined
		if (zip) zip.pipe(file)
		const id = crypto.randomUUID()
		const failed = new Promise((_resolve, reject) => {
			const fail = error => reject(error)
			file.once('error', fail)
			zip?.once('error', fail)
		})
		failed.catch(() => undefined)
		this.#files.set(id, { path, file, out: zip ?? file, failed })
		return id
	}

	#of (id) {
		const entry = this.#files.get(String(id))
		if (!entry) throw new Error('no such file open')
		return entry
	}

	/** its text; when the disk is behind, after it drained (what the page sends next waits) */
	async write (id, text) {
		const { out, failed } = this.#of(id)
		if (!out.write(String(text))) await Promise.race([new Promise(resolve => out.once('drain', resolve)), failed])
	}

	/** ends it: everything written is on the disk */
	async close (id) {
		const { file, out, failed } = this.#of(id)
		this.#files.delete(String(id))
		const closed = new Promise(resolve => file.once('close', resolve))
		out.end()
		await Promise.race([closed, failed])
	}

	/** ends it and removes it (nothing of it was wanted) */
	async abort (id) {
		const entry = this.#files.get(String(id))
		if (!entry) return
		this.#files.delete(String(id))
		const closed = new Promise(resolve => entry.file.once('close', resolve))
		entry.out.destroy()
		if (entry.out !== entry.file) entry.file.destroy()
		await closed
		await fs.promises.rm(entry.path, { force: true })
	}

	/** the app quits: what is open is closed as it is */
	async closeAll () {
		await Promise.all([...this.#files.keys()].map(id => this.close(id).catch(() => undefined)))
	}
}
