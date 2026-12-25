import React, { useEffect, useState } from 'react'
import { AdminApiPort } from '../application/ports'
import { informationMessagesOf } from '../domain/informationI18n'
import { CodeEditor } from './CodeEditor'
import { Icons } from './dialogs'
import { Fact, Information, InformationTab } from './Information'
import { useRecentTab } from './useRecentTab'

export interface FileViewProps {
	admin: AdminApiPort
	schema: string
	path: string
	theme?: 'light' | 'dark'
	locale?: string
	/** changes when the gateway serves another version: read again */
	revision?: string
}

const LANGUAGES: Record<string, 'json' | 'yaml' | 'sql' | 'typescript' | 'javascript'> = { json: 'json', yaml: 'yaml', yml: 'yaml', sql: 'sql', ts: 'typescript', js: 'javascript' }

/** A file of data/ or src/ of a workspace (an export, a script, the code of build), read only */
export const FileView: React.FC<FileViewProps> = ({ admin, schema, path, theme = 'light', locale, revision }) => {
	const t = informationMessagesOf(locale)
	const [tab, setTab] = useRecentTab(['information', 'content'], 'information')
	const [text, setText] = useState<string>()
	const [error, setError] = useState<string>()
	useEffect(() => {
		admin.fileContent(schema, path).then(file => { setText(file.text); setError(undefined) }, e => setError(e?.message ?? String(e)))
	}, [admin, schema, path, revision])
	const language = LANGUAGES[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'plaintext'
	return (
		<section className="lw-file-view" aria-label={path}>
			<div className="lw-toolbar"><strong>{path}</strong></div>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			<div className="lw-toolbar" role="tablist" aria-label={`${path} — ${schema || '/'}`}>
				<InformationTab selected={tab === 'information'} onSelect={() => setTab('information')} locale={locale} />
				<button type="button" role="tab" aria-selected={tab === 'content'} className={tab === 'content' ? 'lw-active' : ''} onClick={() => setTab('content')}><Icons.config size={14} />{t.content}</button>
			</div>
			{tab === 'information' && (
				<Information name={path.split('/').pop() ?? path} noDescription locale={locale} facts={[[t.schema, `/${schema}`], [t.file, path], [t.kind, language], ...(text === undefined ? [] : [[t.lines, text.split('\n').length], [t.size, `${new TextEncoder().encode(text).length} B`]] as Fact[])]} />
			)}
			{tab === 'content' && text !== undefined && <CodeEditor value={text} onChange={() => undefined} language={language} readOnly searchable height="fill" theme={theme} ariaLabel={path} />}
		</section>
	)
}
