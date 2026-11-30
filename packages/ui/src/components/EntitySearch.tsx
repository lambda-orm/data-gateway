import React, { useId, useMemo, useRef, useState } from 'react'
import { isNamePattern, namePattern } from '../domain/namePattern'

export interface EntitySearchProps {
	/** the names it offers (the entities of the diagram, or of the whole domain) */
	names: string[]
	/** one chosen: from the list, or typed whole */
	onChoose: (name: string) => void
	/** a pattern typed (case*, *case*): the entities it finds ('' none: every one) */
	onFilter?: (pattern: string) => void
	label: string
	placeholder?: string
	empty: string
}

/** at most this many in its list: typing narrows it */
const MAX = 30

/**
 * A search of entities with autocomplete: typing lists the names that contain it (the ones that start with it first);
 * ↑ ↓ move in the list, Enter or a click chooses, Esc closes it.
 */
export const EntitySearch: React.FC<EntitySearchProps> = ({ names, onChoose, onFilter, label, placeholder, empty }) => {
	const [text, setText] = useState('')
	const [open, setOpen] = useState(false)
	const [active, setActive] = useState(-1)
	const id = useId()
	const input = useRef<HTMLInputElement>(null)
	const matches = useMemo(() => {
		const q = text.trim().toLowerCase()
		const all = [...new Set(names)].sort((a, b) => a.localeCompare(b))
		if (!q) return all.slice(0, MAX)
		// with *: the ones the pattern finds (case*, *case*, *case)
		if (isNamePattern(q)) return all.filter(namePattern(q)).slice(0, MAX)
		const starts = all.filter(n => n.toLowerCase().startsWith(q))
		const contains = all.filter(n => !n.toLowerCase().startsWith(q) && n.toLowerCase().includes(q))
		return [...starts, ...contains].slice(0, MAX)
	}, [names, text])
	const choose = (name: string) => {
		onFilter?.('')
		onChoose(name)
		setText('')
		setOpen(false)
		setActive(-1)
		input.current?.blur()
	}
	const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, Math.max(matches.length - 1, 0))) }
		if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
		if (e.key === 'Enter') {
			e.preventDefault()
			// a pattern: it stays as the filter of the diagram, its list closed
			if (isNamePattern(text) && !(open && matches[active])) { setOpen(false); return }
			const exact = names.find(n => n.toLowerCase() === text.trim().toLowerCase())
			// the one moved to, else the name typed whole, else the first of the list
			const name = open && matches[active] ? matches[active] : exact ?? (open ? matches[0] : undefined)
			if (name) choose(name)
		}
		if (e.key === 'Escape') { setOpen(false); setText(''); onFilter?.('') }
	}
	return (
		<span className="lw-entity-search">
			<input ref={input} role="combobox" aria-label={label} aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
				aria-activedescendant={open && matches[active] ? `${id}-${active}` : undefined}
				placeholder={placeholder ?? label} value={text} autoComplete="off"
				onChange={e => { setText(e.target.value); setOpen(true); setActive(-1); onFilter?.(isNamePattern(e.target.value) ? e.target.value.trim() : '') }}
				onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKeyDown} />
			{open && (
				<ul id={`${id}-list`} role="listbox" aria-label={label} className="lw-entity-search-list">
					{matches.map((name, i) => (
						<li key={name} id={`${id}-${i}`} role="option" aria-selected={i === active} className={i === active ? 'lw-active' : undefined}
							onMouseDown={e => { e.preventDefault(); choose(name) }} onMouseEnter={() => setActive(i)}>
							{highlight(name, text.trim())}
						</li>
					))}
					{matches.length === 0 && <li className="lw-type" aria-disabled>{empty}</li>}
				</ul>
			)}
		</span>
	)
}

/** the name with what was typed in bold */
const highlight = (name: string, q: string): React.ReactNode => {
	if (!q || q.includes('*')) return name
	const at = name.toLowerCase().indexOf(q.toLowerCase())
	if (at < 0) return name
	return <>{name.slice(0, at)}<strong>{name.slice(at, at + q.length)}</strong>{name.slice(at + q.length)}</>
}
