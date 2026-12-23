import { pdfOfJpeg } from './pdf'

export const DIAGRAM_FILES = ['pdf', 'png', 'svg'] as const
export type DiagramFile = typeof DIAGRAM_FILES[number]

/** The space around the drawing */
const MARGIN = 24

const download = (url: string, name: string) => {
	const link = document.createElement('a')
	link.href = url
	link.download = name
	document.body.appendChild(link)
	link.click()
	link.remove()
}

/** The drawing as a standalone SVG: the whole diagram at scale 1 (its part data-view, moved to box), with its background */
const standaloneSvg = (svg: SVGSVGElement, box: DiagramBox, background: string): { text: string, width: number, height: number } => {
	const width = Math.ceil(box.width + MARGIN * 2)
	const height = Math.ceil(box.height + MARGIN * 2)
	const copy = svg.cloneNode(true) as SVGSVGElement
	copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
	copy.setAttribute('width', String(width))
	copy.setAttribute('height', String(height))
	copy.setAttribute('viewBox', `0 0 ${width} ${height}`)
	copy.removeAttribute('class')
	copy.removeAttribute('style')
	copy.querySelector('[data-view]')?.setAttribute('transform', `translate(${MARGIN - box.x},${MARGIN - box.y})`)
	// the controls of the screen are not part of the drawing
	copy.querySelectorAll('.lw-box-remove, .lw-line-handle').forEach(control => control.remove())
	const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
	rect.setAttribute('width', '100%')
	rect.setAttribute('height', '100%')
	rect.setAttribute('fill', background)
	copy.insertBefore(rect, copy.firstChild)
	return { text: new XMLSerializer().serializeToString(copy), width, height }
}

/** Where the drawing is, at scale 1 */
export interface DiagramBox { x: number, y: number, width: number, height: number }

/** A diagram as a file: PDF, PNG or SVG */
export const saveDiagram = (svg: SVGSVGElement, box: DiagramBox, background: string, name: string, kind: DiagramFile): void => {
	const { text, width, height } = standaloneSvg(svg, box, background)
	const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`
	if (kind === 'svg') { download(url, `${name}.svg`); return }
	const image = new Image()
	image.onload = () => {
		const scale = Math.min(2, 16000 / width, 16000 / height)
		const canvas = document.createElement('canvas')
		canvas.width = Math.round(width * scale)
		canvas.height = Math.round(height * scale)
		const context = canvas.getContext('2d')
		if (!context) return
		context.scale(scale, scale)
		context.drawImage(image, 0, 0)
		if (kind === 'pdf') {
			// a page of the size of the diagram (1 px = 1 pt) with its image, on white (JPEG has no transparency)
			const flat = document.createElement('canvas')
			flat.width = canvas.width
			flat.height = canvas.height
			const paper = flat.getContext('2d')
			if (!paper) return
			paper.fillStyle = background
			paper.fillRect(0, 0, flat.width, flat.height)
			paper.drawImage(canvas, 0, 0)
			const jpeg = atob(flat.toDataURL('image/jpeg', 0.92).split(',')[1])
			const bytes = Uint8Array.from(jpeg, c => c.charCodeAt(0))
			const blobUrl = URL.createObjectURL(new Blob([pdfOfJpeg(bytes, flat.width, flat.height, width, height)], { type: 'application/pdf' }))
			download(blobUrl, `${name}.pdf`)
			setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
			return
		}
		canvas.toBlob(blob => {
			if (!blob) return
			const blobUrl = URL.createObjectURL(blob)
			download(blobUrl, `${name}.png`)
			setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
		}, 'image/png')
	}
	image.src = url
}
