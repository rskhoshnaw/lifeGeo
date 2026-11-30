// The colour of a customer on the maps (plan step 5.96): green when the customer cooperates, red when not (the feature property `cooperates`; a customer not marked is red).
export const COOPERATES_COLOR = '#16a34a'
export const NOT_COOPERATES_COLOR = '#dc2626'
export const customerDotColor = ['case', ['get', 'cooperates'], COOPERATES_COLOR, NOT_COOPERATES_COLOR] as const
export const customerProperties = (c: { code: string; name: string; cooperates?: boolean }) => ({ name: `${c.code} · ${c.name}`, cooperates: c.cooperates === true })
