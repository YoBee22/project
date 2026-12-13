export type Plant = {
  id: string;
  name: string;
  country: string;
  city: string;
  lat: number;
  lon: number;
  capacity: number | null;
  technology: string;
  feedwater: string;
  status: string;
  owner: string;
  year: string;
  source: string;
};

export type PlantFile = {
  generated: string;
  count: number;
  note: string;
  plants: Plant[];
};

export function formatCapacity(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "Unknown";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M m³/day`;
  return `${Math.round(n).toLocaleString("en-US")} m³/day`;
}

export function capacityBand(n: number | null): "hot" | "warn" | "mid" | "cool" | "muted" {
  if (n == null) return "muted";
  if (n > 500_000) return "hot";
  if (n >= 200_000) return "warn";
  if (n >= 50_000) return "mid";
  return "cool";
}
