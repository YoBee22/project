import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, CircleMarker, LayerGroup } from "leaflet";
import { capacityBand, formatCapacity, type Plant } from "@/lib/plants";

const BAND: Record<string, string> = {
  hot: "#ef6f4c",
  warn: "#f0a202",
  mid: "#7dce82",
  cool: "#4aa3df",
  muted: "#6d8494",
};

function radiusFor(capacity: number | null) {
  const band = capacityBand(capacity);
  if (band === "hot") return 9;
  if (band === "warn") return 7;
  if (band === "mid") return 6;
  return 4.5;
}

type Props = {
  plants: Plant[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

export function PlantMap({ plants, selectedId, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const markers = useRef<Map<string, CircleMarker>>(new Map());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [ready, setReady] = useState(false);
  const [drawn, setDrawn] = useState(0);
  const flown = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = await import("leaflet");
      if (cancelled || !host.current || mapRef.current) return;
      const map = L.map(host.current, {
        center: [28, 20],
        zoom: 2,
        minZoom: 2,
        worldCopyJump: true,
      });
      L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
        attribution: "&copy; OpenStreetMap &copy; CARTO",
        subdomains: "abcd",
        maxZoom: 19,
      }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setReady(true);
      requestAnimationFrame(() => map.invalidateSize());
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    let cancelled = false;
    (async () => {
      const L = await import("leaflet");
      if (cancelled || !layerRef.current) return;
      layerRef.current.clearLayers();
      markers.current.clear();
      for (const plant of plants) {
        const band = capacityBand(plant.capacity);
        const marker = L.circleMarker([plant.lat, plant.lon], {
          radius: radiusFor(plant.capacity),
          color: "#f4fbff",
          weight: 1,
          fillColor: BAND[band],
          fillOpacity: 0.9,
        });
        marker.bindTooltip(`${plant.name} · ${formatCapacity(plant.capacity)}`, {
          direction: "top",
          opacity: 0.95,
        });
        marker.on("click", () => onSelectRef.current(plant.id));
        marker.addTo(layerRef.current);
        markers.current.set(plant.id, marker);
      }
      setDrawn((n) => n + 1);
    })();
    return () => {
      cancelled = true;
    };
  }, [plants, ready]);

  useEffect(() => {
    if (!ready || !selectedId || selectedId === flown.current) return;
    const picked = markers.current.get(selectedId);
    if (!picked || !mapRef.current) return;
    flown.current = selectedId;
    markers.current.forEach((m, id) => {
      m.setStyle({ weight: id === selectedId ? 3 : 1 });
    });
    mapRef.current.flyTo(picked.getLatLng(), Math.max(mapRef.current.getZoom(), 6), { duration: 0.55 });
  }, [selectedId, drawn, ready]);

  return <div ref={host} className="h-full w-full" />;
}
