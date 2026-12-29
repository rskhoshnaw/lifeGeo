import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { Protocol } from 'pmtiles'
import { layers, namedFlavor } from '@protomaps/basemaps'
import { currentLang } from '../i18n.ts'

// The map every screen uses (decision D12/D13 stack: MapLibre + OpenStreetMap data).
//
// Own map (plan step 5.16): when VITE_MAP_PMTILES_URL is set, the map is drawn from a vector tile file (PMTiles) on our own server (deploy/map/README.md): free, no limit on
// use, and the labels follow the language of the panel (Central Kurdish name:ckb, Arabic, Persian, English), which the raster tiles cannot do. Right-to-left labels need no
// plugin in this MapLibre version. Without the setting the screens keep the public OpenStreetMap raster tiles, whose usage policy allows only light use.
const glyphs = 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf'
const sprite = 'https://protomaps.github.io/basemaps-assets/sprites/v4/light'

const raster: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
}

export const ownMapAddress = (): string => (import.meta.env.VITE_MAP_PMTILES_URL ?? '').trim()

// The style for the current language. Read when a map is created, so a change of language shows on the next map.
export function mapStyle(): StyleSpecification {
  const address = ownMapAddress()
  if (!address) return raster
  return {
    version: 8,
    glyphs: import.meta.env.VITE_MAP_GLYPHS_URL || glyphs,
    sprite: import.meta.env.VITE_MAP_SPRITE_URL || sprite,
    sources: { protomaps: { type: 'vector', url: `pmtiles://${address}`, attribution: '© OpenStreetMap contributors' } },
    layers: labelLayers(currentLang()),
  }
}

// Central Kurdish: the Protomaps build keeps the names of a fixed list of languages and Kurdish is not on it, so the English name would show. In Kurdistan the local name (the OpenStreetMap
// `name` tag) is Kurdish, in the rest of Iraq Arabic: the label is name:ckb when the tile has it, else the local name, else the English one. Other languages use the library's own rules.
function labelLayers(lang: string): LayerSpecification[] {
  if (lang !== 'ckb') return layers('protomaps', namedFlavor('light'), { lang })
  const field = joinable(['coalesce', ['get', 'name:ckb'], ['get', 'name'], ['get', 'name:en']])
  return layers('protomaps', namedFlavor('light'), { lang: 'en' }).map((layer) =>
    layer.type === 'symbol' && layer.layout?.['text-field'] !== undefined && JSON.stringify(layer.layout['text-field']).includes('"name')
      ? { ...layer, layout: { ...layer.layout, 'text-field': field } }
      : layer,
  ) as LayerSpecification[]
}

// MapLibre joins Arabic-script letters only through the old Unicode presentation forms, and ڵ and ێ have none, so they broke the word apart (plan step 5.181). Each is written as the letter
// that has the forms plus the small v above it (U+065A), which looks the same and joins. (ڕ has its v below and no such spelling; it stays.)
const joiningSpellings: [string, string][] = [['ڵ', 'ل\u065A'], ['ێ', 'ی\u065A']]
function joinable(field: unknown): unknown {
  return joiningSpellings.reduce((text, [letter, spelling]) => ['join', ['split', text, letter], spelling], ['to-string', field] as unknown)
}

let protocol: Protocol | null = null

// Teaches MapLibre the pmtiles:// address (once). Does nothing when the own map is not set.
export function registerMapProtocol(lib: { addProtocol: (name: string, handler: never) => void }) {
  if (!ownMapAddress() || protocol) return
  protocol = new Protocol()
  lib.addProtocol('pmtiles', protocol.tile as never)
}

let prepared = false

// Loads MapLibre for a map (plan step 5.16) and gives it its worker. MapLibre 6 asks for `maplibre-gl-worker.mjs` next to the page; the build does not put the file there, the
// server answered with the home page and the browser refused it ("blocked"), so vector maps (and any map layer drawn from data) could not work. The worker is built with the app
// instead (`?worker&url`, which also brings the files it imports) and handed over here, once.
export async function loadMapLibre() {
  const [lib, worker] = await Promise.all([
    import('maplibre-gl'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ])
  if (!prepared) {
    prepared = true
    lib.setWorkerUrl(worker.default)
    registerMapProtocol(lib)
  }
  return lib
}
