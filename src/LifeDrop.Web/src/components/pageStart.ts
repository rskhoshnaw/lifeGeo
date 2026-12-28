/** How a page opens when it was asked for from the top bar: with the form of a new record, or with one record open (`label` is its number or name). */
export interface PageStart { create?: boolean; open?: { id: string; label: string } }
