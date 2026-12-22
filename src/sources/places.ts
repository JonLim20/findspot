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
  properties: { name?: string; street?: string; city?: string; state?: string; country?: string; extent?: [number, number, number, number] };
}

/**
 * Finds places by name, or reads typed coordinates without asking anyone.
 * Nominatim does not allow searching on every keystroke, so it is asked only when the person presses Enter.
 */
export async function findPlaces(text: string, typing: boolean, signal?: AbortSignal): Promise<Place[]> {
  const typed = parseCoordinates(text);
  if (typed) {
    return [{ name: `${typed[1].toFixed(4)}, ${typed[0].toFixed(4)}`, detail: 'Coordinates you typed', centre: typed, box: boxAround(typed, 8) }];
  }
  try {
    const res = await fetch(`https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(text)}`, { signal });
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as { features: PhotonFeature[] };
    return unique(
      json.features.map((f) => {
        const p = f.properties;
        const e = p.extent;
        const centre = f.geometry.coordinates;
        return {
          name: p.name ?? p.street ?? text,
          detail: [...new Set([p.city, p.state, p.country].filter((x) => x && x !== p.name))].join(', '),
          centre,
          box: e ? [e[0], e[3], e[2], e[1]] : boxAround(centre, 8),
        } satisfies Place;
      }),
    );
  } catch (e) {
    if (typing || signal?.aborted) throw e;
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(text)}`, { signal });
    if (!res.ok) throw new Error('Place search is not answering.');
    const json = (await res.json()) as { name: string; display_name: string; lon: string; lat: string; boundingbox: [string, string, string, string] }[];
    return unique(
      json.map((r) => {
        const [s, n, w, east] = r.boundingbox.map(Number);
        return { name: r.name || r.display_name.split(',')[0], detail: r.display_name.split(',').slice(1).join(',').trim(), centre: [Number(r.lon), Number(r.lat)], box: [w, s, east, n] } satisfies Place;
      }),
    );
  }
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
