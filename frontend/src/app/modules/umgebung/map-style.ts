import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  LayerSpecification,
  StyleSpecification,
} from 'maplibre-gl';

import { CLUSTERED_TO, DOT, type Side } from './map-view';

/** Each is the token `--color-map-…`. */
const MAP_COLORS = [
  'ground',
  'wood',
  'green',
  'water',
  'built',
  'building',
  'road',
  'road-edge',
  'highway',
  'highway-edge',
  'path',
  'text',
  'text-wood',
  'text-water',
  'route',
  'route-edge',
] as const;
export type MapColors = Record<(typeof MAP_COLORS)[number], string>;

export function mapColors(style: CSSStyleDeclaration): MapColors {
  return Object.fromEntries(
    MAP_COLORS.map((name) => [name, style.getPropertyValue(`--color-map-${name}`).trim()]),
  ) as MapColors;
}

/** Layers a tap may find something in. */
export const CLUSTERS = 'clusters';
export const PLACES = 'places';
/** The way of a line; its stops are the layer to tap. */
export const ROUTE = 'route';
export const ROUTE_STOPS = 'route-stops';
export const TILES = 'map';
export const CLUSTER_IMAGE = 'cluster';
/** Said of a cluster that an element over the map stands for. */
export const ASIDE = 'aside';

/** Drawn from the font the app ships: `Bold` in the first name makes it bold. */
const BOLD = ['Plus Jakarta Sans Bold', 'Plus Jakarta Sans'];
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:de'], ['get', 'name']];

type Width = DataDrivenPropertyValueSpecification<number>;
/** By the zoom, growing like the map does. */
function growing(...stops: number[]): Width {
  return ['interpolate', ['exponential', 1.6], ['zoom'], ...stops] as unknown as Width;
}
const kinds = (...names: string[]): ExpressionSpecification => [
  'in',
  ['get', 'kind'],
  ['literal', names],
];

/**
 * The map in the schema of Protomaps 4, and the places on it. Its layer `landcover`
 * stays out: it would need a source of its own to be named.
 *
 * @param rem pixels
 */
export function mapStyle(color: MapColors, tiles: string, rem: number): StyleSpecification {
  const base = { source: TILES } as const;
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const label = (textColor: string, width = 1.5) => ({
    'text-color': textColor,
    'text-halo-color': color.ground,
    'text-halo-width': width,
  });
  const unlessAside: ExpressionSpecification = [
    'case',
    ['boolean', ['feature-state', ASIDE], false],
    0,
    1,
  ];
  const layers: LayerSpecification[] = [
    { id: 'ground', type: 'background', paint: { 'background-color': color.ground } },
    {
      ...base,
      id: 'built',
      type: 'fill',
      'source-layer': 'landuse',
      filter: kinds('residential', 'commercial', 'industrial', 'railway', 'school', 'hospital'),
      paint: { 'fill-color': color.built },
    },
    {
      ...base,
      id: 'green',
      type: 'fill',
      'source-layer': 'landuse',
      filter: kinds(
        ...['park', 'grass', 'grassland', 'meadow', 'garden', 'cemetery', 'golf_course', 'pitch'],
        ...['orchard', 'vineyard', 'allotments', 'village_green', 'recreation_ground'],
        ...['playground', 'zoo', 'scrub'],
      ),
      paint: { 'fill-color': color.green },
    },
    {
      ...base,
      id: 'wood',
      type: 'fill',
      'source-layer': 'landuse',
      filter: kinds('forest', 'wood'),
      paint: { 'fill-color': color.wood },
    },
    {
      ...base,
      id: 'water',
      type: 'fill',
      'source-layer': 'water',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': color.water },
    },
    {
      ...base,
      id: 'river',
      type: 'line',
      'source-layer': 'water',
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: round,
      paint: { 'line-color': color.water, 'line-width': growing(9, 0.8, 13, 1.6, 17, 9) },
    },
    {
      ...base,
      id: 'building',
      type: 'fill',
      'source-layer': 'buildings',
      minzoom: 14,
      paint: { 'fill-color': color.building },
    },
    {
      ...base,
      id: 'border',
      type: 'line',
      'source-layer': 'boundaries',
      filter: ['==', ['get', 'kind'], 'country'],
      paint: { 'line-color': color.path, 'line-width': 1.5, 'line-dasharray': [4, 2] },
    },
    {
      ...base,
      id: 'path',
      type: 'line',
      'source-layer': 'roads',
      minzoom: 13,
      filter: ['==', ['get', 'kind'], 'path'],
      paint: {
        'line-color': color.path,
        'line-width': growing(13, 0.8, 17, 2.2),
        'line-dasharray': [3, 2],
      },
    },
    {
      ...base,
      id: 'rail',
      type: 'line',
      'source-layer': 'roads',
      minzoom: 10,
      filter: ['==', ['get', 'kind'], 'rail'],
      paint: { 'line-color': color['road-edge'], 'line-width': growing(10, 0.8, 17, 3) },
    },
  ];
  // the edges first, so that crossings are open; the wide ones on top
  const main: ExpressionSpecification = [
    'in',
    ['get', 'kind_detail'],
    ['literal', ['primary', 'trunk']],
  ];
  const mainOr = (one: string, other: string): ExpressionSpecification => [
    'case',
    main,
    one,
    other,
  ];
  const roads = [
    {
      name: 'minor',
      filter: kinds('minor_road'),
      minzoom: 12,
      widths: [12, 0.6, 14, 2.6, 17, 14],
      fill: color.road,
      edge: color['road-edge'],
    },
    {
      name: 'major',
      filter: kinds('major_road'),
      minzoom: 0,
      widths: [7, 0.8, 12, 3, 17, 20],
      fill: mainOr(color.highway, color.road),
      edge: mainOr(color['highway-edge'], color['road-edge']),
    },
    {
      name: 'highway',
      filter: kinds('highway'),
      minzoom: 0,
      widths: [5, 1, 9, 2.4, 12, 4, 17, 24],
      fill: color.highway,
      edge: color['highway-edge'],
    },
  ];
  for (const below of [true, false]) {
    for (const { name, filter, minzoom, widths, fill, edge } of roads) {
      layers.push({
        ...base,
        id: below ? `${name}-edge` : name,
        type: 'line',
        'source-layer': 'roads',
        minzoom,
        filter,
        layout: round,
        paint: {
          'line-color': below ? edge : fill,
          'line-width': growing(...widths.map((n, i) => (i % 2 && below ? n * 1.12 + 1.2 : n))),
        },
      });
    }
  }
  // below the names, or those of the towns it passes would be struck through
  const way = {
    type: 'line' as const,
    source: ROUTE,
    filter: ['==', ['geometry-type'], 'LineString'] as ExpressionSpecification,
  };
  layers.push(
    {
      ...way,
      id: 'route-edge',
      layout: round,
      paint: { 'line-color': color['route-edge'], 'line-width': 0.55 * rem },
    },
    {
      ...way,
      id: ROUTE,
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': color.route,
        'line-width': 0.3 * rem,
        'line-dasharray': [2, 0.8],
      },
    },
    {
      ...base,
      id: 'road-name',
      type: 'symbol',
      'source-layer': 'roads',
      minzoom: 14,
      filter: ['all', ['has', 'name'], kinds('minor_road', 'major_road')],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 400,
        'text-field': NAME,
        'text-font': BOLD,
        'text-size': 0.875 * rem,
      },
      paint: label(color.text),
    },
    {
      ...base,
      id: 'river-name',
      type: 'symbol',
      'source-layer': 'water',
      minzoom: 12,
      filter: ['all', ['has', 'name'], ['==', ['geometry-type'], 'LineString']],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 500,
        'text-field': NAME,
        'text-font': BOLD,
        'text-size': 0.9375 * rem,
      },
      paint: label(color['text-water']),
    },
    {
      ...base,
      id: 'water-name',
      type: 'symbol',
      'source-layer': 'water',
      minzoom: 11,
      filter: ['all', ['has', 'name'], ['==', ['geometry-type'], 'Point']],
      layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': rem, 'text-max-width': 8 },
      paint: label(color['text-water']),
    },
    {
      ...base,
      id: 'landscape-name',
      type: 'symbol',
      'source-layer': 'pois',
      minzoom: 12,
      filter: ['all', ['has', 'name'], kinds('peak', 'forest')],
      layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': rem, 'text-max-width': 8 },
      paint: label(color['text-wood']),
    },
    {
      ...base,
      id: 'town-name',
      type: 'symbol',
      'source-layer': 'places',
      filter: kinds('locality', 'neighbourhood', 'macrohood'),
      layout: {
        'symbol-sort-key': ['coalesce', ['get', 'sort_key'], ['get', 'min_zoom'], 20],
        'text-field': NAME,
        'text-font': BOLD,
        'text-size': [
          'case',
          ['!=', ['get', 'kind'], 'locality'],
          0.9375 * rem,
          ['>=', ['coalesce', ['get', 'population_rank'], 0], 8],
          1.375 * rem,
          1.125 * rem,
        ],
        'text-max-width': 8,
        'text-padding': 6,
      },
      paint: label(color.text, 2),
    },
    {
      id: ROUTE_STOPS,
      type: 'circle',
      source: ROUTE,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-color': color['route-edge'],
        // from far away they would lie on each other
        'circle-radius': [
          ...['interpolate', ['linear'], ['zoom']],
          ...[10, ['case', ['get', 'tapped'], 0.4 * rem, 0.15 * rem]],
          ...[13, ['case', ['get', 'tapped'], 0.5 * rem, (DOT.half - 0.15) * rem]],
        ] as ExpressionSpecification,
        'circle-stroke-color': color.route,
        'circle-stroke-width': growing(10, 0.1 * rem, 13, 0.15 * rem),
      },
    },
    {
      id: 'route-name',
      type: 'symbol',
      source: ROUTE,
      filter: ['has', 'side'],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': BOLD,
        'text-size': 0.875 * rem,
        'text-max-width': 100,
        'text-padding': 0,
        'text-anchor': ['get', 'anchor'],
        'text-offset': ['get', 'offset'],
      },
      paint: label(color.text, 2),
    },
    {
      id: PLACES,
      type: 'symbol',
      source: PLACES,
      filter: ['!', ['has', 'point_count']],
      layout: { 'icon-image': ['get', 'image'], 'icon-allow-overlap': true },
    },
    {
      id: CLUSTERS,
      type: 'symbol',
      source: PLACES,
      filter: ['has', 'point_count'],
      layout: {
        'icon-image': CLUSTER_IMAGE,
        'icon-allow-overlap': true,
        'text-field': ['get', 'point_count'],
        'text-font': BOLD,
        'text-size': 1.375 * rem,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': color.text, 'icon-opacity': unlessAside, 'text-opacity': unlessAside },
    },
  );
  return {
    version: 8,
    sources: {
      // sparse: a tile the box does not have is drawn from the coarser one above it
      [TILES]: { type: 'vector', tiles: [tiles], maxzoom: 15, sparse: true },
      [PLACES]: {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        cluster: true,
        clusterRadius: 4 * rem,
        clusterMaxZoom: CLUSTERED_TO,
      },
      [ROUTE]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers,
  };
}

/** What a stop of the route needs to have its name on that side, for the layer `route-name`. */
export function nameBeside(side: Side): object {
  const away = (DOT.half + DOT.gap) / 0.875;
  const [anchor, offset] = (
    {
      right: ['left', [away, 0]],
      left: ['right', [-away, 0]],
      below: ['top', [0, away]],
      above: ['bottom', [0, -away]],
    } as const
  )[side];
  return { side, anchor, offset };
}
