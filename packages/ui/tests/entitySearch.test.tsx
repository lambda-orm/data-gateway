// The search of entities of the diagrams: autocomplete by what is typed, the keys, and where it goes
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { EntitySearch } from '../src/components/EntitySearch'

afterEach(cleanup)

const NAMES = ['Customers', 'CaseTypes', 'Cases', 'Orders', 'OrderCases']

describe('the search of entities', () => {
	test('typing lists the names that start with it first, then those that contain it; a click chooses', () => {
		const chosen = vi.fn()
		render(<EntitySearch names={NAMES} onChoose={chosen} label="Find an entity" empty="no entity" />)
		const input = screen.getByRole('combobox', { name: 'Find an entity' })
		fireEvent.change(input, { target: { value: 'case' } })
		expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Cases', 'CaseTypes', 'OrderCases'])
		fireEvent.mouseDown(screen.getAllByRole('option').find(o => o.textContent === 'OrderCases')!)
		expect(chosen).toHaveBeenCalledWith('OrderCases')
		expect((input as HTMLInputElement).value).toBe('')
	})

	test('↓ and Enter choose from the list; nothing found says so; Esc closes it', () => {
		const chosen = vi.fn()
		render(<EntitySearch names={NAMES} onChoose={chosen} label="Find an entity" empty="no entity" />)
		const input = screen.getByRole('combobox')
		fireEvent.change(input, { target: { value: 'ord' } })
		fireEvent.keyDown(input, { key: 'ArrowDown' })
		fireEvent.keyDown(input, { key: 'Enter' })
		expect(chosen).toHaveBeenCalledWith('OrderCases')
		fireEvent.change(input, { target: { value: 'zzz' } })
		expect(screen.getByText('no entity')).toBeTruthy()
		fireEvent.keyDown(input, { key: 'Escape' })
		expect(screen.queryByRole('listbox')).toBeNull()
	})
})
