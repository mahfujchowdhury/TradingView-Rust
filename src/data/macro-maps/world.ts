/*
 * World map data for Macro Maps: the TopoJSON countries, and the country
 * names, capitals, populations, flags and the groups of the country list.
 * The flags themselves come from the app's lazy flag set (country-flags.ts).
 */
import type { GeometryCollection, Topology } from "topojson-specification";
import meta from "./world-meta.json";
import topology from "./world-topology.json";

export type CountryMeta = { n: string; c: string; p: number | null };
export type CountryGroup = [name: string, ids: string[]];

const WORLD = meta as unknown as {
  META: Record<string, CountryMeta>;
  FLAG: Record<string, string>;
  GROUPS: CountryGroup[];
  A2N: Record<string, string | undefined>;
  N2A: Record<string, string | undefined>;
};

export const META = WORLD.META;
export const FLAG = WORLD.FLAG;
export const GROUPS = WORLD.GROUPS;
export const A2N = WORLD.A2N;
export const N2A = WORLD.N2A;
export const TOPO = topology as unknown as Topology<{ countries: GeometryCollection }>;

/** A country's metadata; the unknown pieces stay empty. */
export function countryMeta(id: string): CountryMeta {
  return META[id] ?? META[`${Number(id)}`] ?? { n: id, c: "", p: null };
}
