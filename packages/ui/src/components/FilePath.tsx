import React, { useEffect, useState } from 'react'
import { Locale, messagesOf } from '../domain/i18n'

export const CopyIcon: React.FC = () => (
	<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
	</svg>
)
export const CheckIcon: React.FC = () => (
	<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M20 6 9 17l-5-5" />
	</svg>
)

export interface FilePathProps {
	/** the name of the file */
	name: string
	/** its whole path, where the platform gives it (the desktop IDE); a browser gives only the name */
	path?: string
	/** a mark after it (⚠ when it is incomplete) */
	mark?: string
	locale?: Locale
}

/**
 * A file a result was saved to: its whole path where there is one, else its name (a browser doesn't tell the page its
 * folder, and says so), and a button that copies what is shown.
 */
export const FilePath: React.FC<FilePathProps> = ({ name, path, mark, locale }) => {
	const m = messagesOf(locale)
	const [copied, setCopied] = useState(false)
	useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(timer) }, [copied])
	const text = path ?? name
	return (
		<span className="lw-file-path">
			<code title={path ? undefined : m.fileNameOnly}>{text}</code>{mark ? ` ${mark}` : ''}
			<button type="button" className="lw-icon" aria-label={copied ? m.copied : (path ? m.copyPath : m.copyName)} title={copied ? m.copied : (path ? m.copyPath : m.copyName)}
				onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined)}>
				{copied ? <CheckIcon /> : <CopyIcon />}
			</button>
		</span>
	)
}
