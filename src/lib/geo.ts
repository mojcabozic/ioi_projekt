import { geoMercator, geoPath, type GeoPath, type GeoProjection } from 'd3-geo';
import { curveCatmullRom, line } from 'd3-shape';
import { feature } from 'topojson-client';
import type { Feature, FeatureCollection } from 'geojson';
import type { Level, Topology } from '../data/types';

export const MAP_WIDTH = 760;
export const MAP_HEIGHT = 560;
const MAP_PADDING = 18;

export interface GeoLayer {
  level: Level;
  collection: FeatureCollection;
  features: Feature[];
  projection: GeoProjection;
  pathGenerator: GeoPath;
  pathById: Map<string, string>;
}

export function createGeoLayer(
  level: Level,
  topology: Topology,
  width = MAP_WIDTH,
  height = MAP_HEIGHT,
): GeoLayer {
  const objectName = level === 'municipality' ? 'municipalities' : 'regions';
  const raw = feature(topology as never, topology.objects[objectName] as never);
  const collection = (raw as unknown as FeatureCollection) ?? {
    type: 'FeatureCollection',
    features: [],
  };
  const projection = geoMercator().fitExtent(
    [
      [MAP_PADDING, MAP_PADDING],
      [width - MAP_PADDING, height - MAP_PADDING],
    ],
    collection as never,
  );
  const pathGenerator = geoPath(projection);
  const pathById = new Map<string, string>();
  const features = collection.features.filter(
    (item): item is Feature => Boolean(item && item.type === 'Feature'),
  );
  for (const item of features) {
    const id = String(item.id ?? (item.properties as Record<string, unknown> | null)?.id ?? '');
    const d = pathGenerator(item as never);
    if (id && d) pathById.set(id, d);
  }
  return { level, collection, features, projection, pathGenerator, pathById };
}

export function projectLonLat(
  projection: GeoProjection,
  lonLat: [number, number],
): [number, number] {
  const projected = projection(lonLat);
  if (!projected) return [0, 0];
  return [projected[0], projected[1]];
}

const arcLine = line<[number, number]>()
  .x((point) => point[0])
  .y((point) => point[1])
  .curve(curveCatmullRom.alpha(0.5));

export interface ArcGeometry {
  d: string;
  /** Point used to anchor the tooltip near the curve. */
  anchor: [number, number];
}

export function buildArcGeometry(
  start: [number, number],
  end: [number, number],
  curveSide = 1,
): ArcGeometry {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  if (length < 0.5) {
    return { d: '', anchor: [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2] };
  }
  const normalX = -dy / length;
  const normalY = dx / length;
  const bend = Math.min(72, 10 + length * 0.14) * curveSide;
  const midX = (start[0] + end[0]) / 2;
  const midY = (start[1] + end[1]) / 2;
  const control: [number, number] = [
    midX + normalX * bend,
    midY + normalY * bend,
  ];
  const d = arcLine([start, control, end]) ?? '';
  return { d, anchor: control };
}
