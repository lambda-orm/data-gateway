/**
 * Frames of the channel over a socket: [4 bytes: length of the header][header JSON][4 bytes: length of the body][body].
 * The body is the `json` bytes of a response (a result already serialized travels as is, not inside another JSON).
 */
export const encodeFrame = (message: object): Buffer => {
	const { json, ...rest } = message as { json?: Uint8Array }
	const header = Buffer.from(JSON.stringify(rest))
	const body = json ? Buffer.from(json.buffer, json.byteOffset, json.byteLength) : Buffer.alloc(0)
	const frame = Buffer.allocUnsafe(8 + header.length + body.length)
	frame.writeUInt32BE(header.length, 0)
	header.copy(frame, 4)
	frame.writeUInt32BE(body.length, 4 + header.length)
	body.copy(frame, 8 + header.length)
	return frame
}

/**
 * Collects chunks of a socket and emits each complete message. The chunks wait in a list and are joined once, when
 * the frame they belong to is complete: a large result (many chunks) is copied once, not once per chunk.
 */
export class FrameDecoder {
	private chunks: Buffer[] = []
	private length = 0
	/** the bytes the current frame needs (header lengths and body), once its lengths are known */
	private needed = 0

	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly onMessage: (message: any) => void) {}

	public push (chunk: Buffer): void {
		this.chunks.push(chunk)
		this.length += chunk.length
		for (;;) {
			if (this.needed === 0 || this.length < this.needed) {
				if (this.needed > 0) return
				const needed = this.frameLength()
				if (needed === undefined) return
				this.needed = needed
				if (this.length < needed) return
			}
			const buffer = this.joined()
			const headerLength = buffer.readUInt32BE(0)
			const end = this.needed
			const bodyLength = end - 8 - headerLength
			const message = JSON.parse(buffer.subarray(4, 4 + headerLength).toString())
			if (bodyLength > 0) message.json = new Uint8Array(buffer.subarray(8 + headerLength, end))
			const rest = buffer.subarray(end)
			this.chunks = rest.length ? [rest] : []
			this.length = rest.length
			this.needed = 0
			this.onMessage(message)
		}
	}

	/** the length of the frame at the start, when its two length fields have arrived */
	private frameLength (): number | undefined {
		if (this.length < 4) return undefined
		const head = this.joined()
		const headerLength = head.readUInt32BE(0)
		if (this.length < 8 + headerLength) return undefined
		return 8 + headerLength + head.readUInt32BE(4 + headerLength)
	}

	/** the chunks as one buffer (and kept so: a later join doesn't copy them again) */
	private joined (): Buffer {
		if (this.chunks.length > 1) this.chunks = [Buffer.concat(this.chunks, this.length)]
		return this.chunks[0]
	}
}
