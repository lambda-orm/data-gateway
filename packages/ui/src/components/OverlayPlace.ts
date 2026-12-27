import { createContext } from 'react'

/** Where the dialogs are drawn, over the page: the body, or what the host gives (the elements: with their colors) */
export const OverlayPlaceContext = createContext<HTMLElement | undefined>(undefined)
