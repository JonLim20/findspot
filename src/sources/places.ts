import { boxAround, parseCoordinates } from '../core/geo';
import type { LngLat, LngLatBox } from '../core/types';

export interface Place {
  name: string;
  detail: string;
  centre: LngLat;
  box: LngLatBox;
}

interface PhotonFeature {
  geometry: { coordinates: LngLat };
  properties: { name?: string; street?: string; city?: string; state?: string; country?: string; osm_value?: string; type?: string; extent?: [number, number, number, number] };
}

/** Reads typed coordinates without asking anyone. */
export function placeFromCoordinates(text: string): Place | null {
  const typed = parseCoordinates(text);
  return typed && { name: `${typed[1].toFixed(4)}, ${typed[0].toFixed(4)}`, detail: 'Coordinates you typed', centre: typed, box: boxAround(typed, 8) };
}

/**
 * Finds places by name. Call it only when the person asks for a search, never while they type:
 * Nominatim does not allow that, and it would tell the service about every keystroke.
 */
export async function findPlaces(text: string, signal?: AbortSignal): Promise<Place[]> {
  try {
    return await askNominatim(text, signal);
  } catch (e) {
    if (signal?.aborted) throw e;
    return askPhoton(text, signal);
  }
}

async function askNominatim(text: string, signal?: AbortSignal): Promise<Place[]> {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=en&q=${encodeURIComponent(text)}`, { signal });
  if (!res.ok) throw new Error(`Nominatim answered ${res.status}`);
  const json = (await res.json()) as { name: string; display_name: string; type?: string; lon: string; lat: string; boundingbox: [string, string, string, string] }[];
  return unique(
    json.map((r) => {
      const [s, n, w, e] = r.boundingbox.map(Number);
      const [first, ...rest] = r.display_name.split(',').map((x) => x.trim());
      return { name: r.name || first, detail: describe(r.type, shorten(rest)), centre: [Number(r.lon), Number(r.lat)], box: [w, s, e, n] } satisfies Place;
    }),
  );
}

/** A second service for when the first is busy. It ranks shops and houses too highly, so those go last. */
async function askPhoton(text: string, signal?: AbortSignal): Promise<Place[]> {
  const res = await fetch(`https://photon.komoot.io/api/?limit=10&lang=en&q=${encodeURIComponent(text)}`, { signal });
  if (!res.ok) throw new Error(`Photon answered ${res.status}`);
  const json = (await res.json()) as { features: PhotonFeature[] };
  const small = (f: PhotonFeature): number => Number(['house', 'street'].includes(f.properties.type ?? ''));
  return unique(
    json.features
      .sort((a, b) => small(a) - small(b))
      .slice(0, 6)
      .map((f) => {
        const p = f.properties;
        const e = p.extent;
        const centre = f.geometry.coordinates;
        return {
          name: p.name ?? p.street ?? text,
          detail: describe(p.osm_value, [...new Set([p.city, p.state, p.country].filter((x): x is string => Boolean(x) && x !== p.name))]),
          centre,
          box: e ? [e[0], e[3], e[2], e[1]] : boxAround(centre, 8),
        } satisfies Place;
      }),
  );
}

/** Long addresses become their nearest and widest parts. */
function shorten(parts: string[]): string[] {
  const words = parts.filter((x) => !/^[\d\s-]+$/.test(x));
  return words.length > 3 ? [words[0], ...words.slice(-2)] : words;
}

/** "Ruins in Siem Reap, Cambodia" tells two places of one name apart. */
function describe(kind: string | undefined, where: string[]): string {
  const plain = kind && !['yes', 'administrative', 'unclassified', 'locality'].includes(kind) ? kind.replace(/_/g, ' ') : '';
  const start = plain && plain.charAt(0).toUpperCase() + plain.slice(1);
  return start && where.length ? `${start} in ${where.join(', ')}` : start || where.join(', ');
}

function unique(places: Place[]): Place[] {
  const seen = new Set<string>();
  return places.filter((p) => {
    const k = `${p.name}|${p.detail}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
