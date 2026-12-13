import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Droplets, Search } from "lucide-react";
import { PlantMap } from "@/components/plant-map";
import { formatCapacity, type Plant, type PlantFile } from "@/lib/plants";
import plantFile from "../../public/data/plants.json";

export const Route = createFileRoute("/")({ component: Home });

const DATA = plantFile as PlantFile;

const FEEDS = ["Seawater", "Brackish", "Wastewater", "River", "Brine", "Fresh", "Other"] as const;

function Home() {
  const [q, setQ] = useState("");
  const [tech, setTech] = useState("");
  const [feed, setFeed] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"list" | "plant">("list");

  const file = DATA;

  const plants = file?.plants ?? [];

  const techs = useMemo(() => {
    const s = new Set<string>();
    for (const p of plants) if (p.technology) s.add(p.technology);
    return [...s].sort();
  }, [plants]);

  const statuses = useMemo(() => {
    const s = new Set<string>();
    for (const p of plants) if (p.status) s.add(p.status);
    return [...s].sort();
  }, [plants]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return plants.filter((p) => {
      if (tech && p.technology !== tech) return false;
      if (feed && p.feedwater !== feed) return false;
      if (status && p.status !== status) return false;
      if (!query) return true;
      return `${p.name} ${p.city} ${p.country} ${p.owner}`.toLowerCase().includes(query);
    });
  }, [plants, q, tech, feed, status]);

  const totals = useMemo(() => {
    let capacity = 0;
    const countries = new Set<string>();
    for (const p of filtered) {
      if (p.capacity) capacity += p.capacity;
      if (p.country) countries.add(p.country);
    }
    return { capacity, countries: countries.size };
  }, [filtered]);

  const active = plants.find((p) => p.id === selected) ?? null;

  function choose(id: string) {
    setSelected(id);
    setSheet("plant");
  }

  function downloadCsv() {
    const header = [
      "id",
      "name",
      "country",
      "city",
      "lat",
      "lon",
      "capacity_m3_day",
      "technology",
      "feedwater",
      "status",
      "owner",
      "year",
      "source",
    ];
    const lines = [header.join(",")];
    for (const p of filtered) {
      lines.push(
        [p.id, p.name, p.country, p.city, p.lat, p.lon, p.capacity ?? "", p.technology, p.feedwater, p.status, p.owner, p.year, p.source]
          .map((v) => `"${String(v).replaceAll('"', '""')}"`)
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "desal_plants.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="relative h-dvh md:grid md:grid-cols-[22.5rem_1fr]">
      <section className="absolute inset-0 md:static">
        {file.plants.length ? (
          <PlantMap plants={filtered} selectedId={selected} onSelect={choose} />
        ) : (
          <div className="flex h-full items-center justify-center text-muted">No plant data</div>
        )}
        <ul className="pointer-events-none absolute bottom-4 left-3 z-[400] hidden rounded-xl border border-line bg-surface/90 p-3 text-xs text-muted backdrop-blur md:block">
          <li className="mb-1 font-medium tracking-wide text-fg">Capacity</li>
          <Legend swatch="bg-hot" label="Over 500,000 m³/day" />
          <Legend swatch="bg-warn" label="200,000 – 500,000" />
          <Legend swatch="bg-mid" label="50,000 – 200,000" />
          <Legend swatch="bg-cool" label="Under 50,000" />
        </ul>
      </section>

      <aside className="absolute inset-x-0 bottom-0 z-[500] flex max-h-[48%] flex-col rounded-t-2xl border border-line bg-surface md:static md:max-h-none md:h-dvh md:rounded-none md:border-y-0 md:border-l-0">
        <header className="flex items-start gap-3 px-4 pt-4 pb-2">
          <span className="mt-0.5 flex size-9 items-center justify-center rounded-lg bg-primary text-primary-fg">
            <Droplets className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-xl leading-tight font-semibold tracking-tight">Desal Atlas</h1>
            <p className="text-xs text-muted">Public desalination plants, searchable</p>
          </div>
        </header>

        <div className="px-4 pb-2">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, city, owner"
              className="h-11 w-full rounded-lg border border-line bg-bg pr-3 pl-9 text-sm text-fg outline-none placeholder:text-muted focus:border-primary"
            />
          </label>
        </div>

        <div className="flex gap-2 overflow-x-auto px-4 pb-2">
          <FilterSelect label="Tech" value={tech} onChange={setTech} options={techs} />
          <FilterSelect label="Status" value={status} onChange={setStatus} options={statuses} />
          <button
            type="button"
            onClick={downloadCsv}
            className="h-11 shrink-0 rounded-lg border border-line px-3 text-sm text-fg hover:bg-surface-2"
          >
            CSV
          </button>
        </div>
        <div className="flex gap-1.5 overflow-x-auto px-4 pb-3">
          <Chip active={feed === ""} onClick={() => setFeed("")} label="All water" />
          {FEEDS.map((f) => (
            <Chip key={f} active={feed === f} onClick={() => setFeed(feed === f ? "" : f)} label={f} />
          ))}
        </div>

        <p className="border-y border-line px-4 py-2 text-xs text-muted">
          {filtered.length.toLocaleString()} plants · {formatCapacity(totals.capacity)} · {totals.countries}{" "}
          countries
          {file.generated ? ` · updated ${file.generated}` : ""}
        </p>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {active && sheet === "plant" ? (
            <PlantDetail plant={active} onBack={() => setSheet("list")} />
          ) : (
            <ul>
              {filtered.slice(0, 250).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => choose(p.id)}
                    className={`flex w-full items-start justify-between gap-3 border-b border-line px-4 py-3 text-left hover:bg-surface-2 ${
                      selected === p.id ? "bg-surface-2" : ""
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {[p.city, p.country].filter(Boolean).join(" · ")}
                      </span>
                      <span className="mt-1 block text-xs text-muted">
                        {p.technology} · {p.feedwater}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-medium text-primary">{formatCapacity(p.capacity)}</span>
                  </button>
                </li>
              ))}
              {filtered.length > 250 && (
                <li className="px-4 py-3 text-xs text-muted">Showing 250 of {filtered.length}. Narrow the search.</li>
              )}
              {filtered.length === 0 && (
                <li className="px-4 py-8 text-center text-sm text-muted">No plants match these filters.</li>
              )}
            </ul>
          )}
        </div>
        {sheet === "list" && (
          <p className="hidden border-t border-line px-4 py-2 text-[11px] leading-snug text-muted md:block">
            {file.note}
          </p>
        )}
      </aside>
    </main>
  );
}

function Legend({ swatch, label }: { swatch: string; label: string }) {
  return (
    <li className="mt-1 flex items-center gap-2">
      <span className={`size-2.5 rounded-full ${swatch}`} />
      {label}
    </li>
  );
}

function Chip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-9 shrink-0 rounded-full px-3 text-xs ${
        active ? "bg-primary text-primary-fg" : "bg-bg text-muted hover:text-fg"
      }`}
    >
      {label}
    </button>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-bg px-2 text-sm text-fg"
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

function PlantDetail({ plant, onBack }: { plant: Plant; onBack: () => void }) {
  const rows: [string, string][] = [
    ["Capacity", formatCapacity(plant.capacity)],
    ["Technology", plant.technology || "—"],
    ["Feedwater", plant.feedwater || "—"],
    ["Status", plant.status || "—"],
    ["Owner", plant.owner || "—"],
    ["Online", plant.year || "—"],
    ["Source", plant.source],
    ["Coordinates", `${plant.lat.toFixed(3)}, ${plant.lon.toFixed(3)}`],
  ];
  return (
    <div className="px-4 py-3">
      <button type="button" onClick={onBack} className="mb-3 h-10 text-sm text-primary">
        ← Back to list
      </button>
      <h2 className="font-display text-lg leading-snug font-semibold">{plant.name}</h2>
      <p className="mb-4 text-sm text-muted">{[plant.city, plant.country].filter(Boolean).join(" · ")}</p>
      <dl className="grid grid-cols-[7rem_1fr] gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
