import { useEffect, useState } from "react";
import { Select, Spin } from "antd";
import { authenticatedFetch } from "../../lib/auth";
import { readFavorites } from "../../lib/allegro-favorites";

type Category = { id: string; name: string; path: string };

export default function AllegroCategorySelect({ value, title, expanded, onChange }: {
  value: string;
  title: string;
  expanded: boolean;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Category>();
  const [results, setResults] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // Resolve saved IDs only when their form is expanded, including in bulk editing.
  const resolveId = !open && expanded && value && selected?.id !== value;
  const phrase = open ? search.trim() || title.trim().slice(0, 200) : resolveId ? value : "";
  useEffect(() => {
    setResults([]);
    setError("");
    setLoading(!!phrase);
    if (!phrase) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ phrase });
        if (open && !search.trim()) params.set("suggest", "1");
        const response = await authenticatedFetch("/v1/admin/allegro/categories?" + params, { signal });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.categories)) throw new Error(data.error || "Nie udało się pobrać kategorii.");
        if (signal.aborted) return;
        if (open) setResults(data.categories);
        else setSelected(data.categories.find((category: Category) => category.id === phrase));
      } catch (reason) {
        if (!signal.aborted) setError(reason instanceof Error ? reason.message : "Nie udało się pobrać kategorii.");
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }, search.trim() ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [phrase, open, search]);

  const favorites = open && !search.trim() ? readFavorites() : [];
  const choices = [...favorites, ...results.filter(c => !favorites.some(f => f.id === c.id))];
  return <Select
    aria-label="Kategoria Allegro"
    data-field="categoryId"
    className="!w-full"
    placeholder="Wyszukaj po nazwie lub ID"
    showSearch allowClear filterOption={false} virtual={false}
    value={value || undefined}
    searchValue={search}
    onSearch={setSearch}
    onOpenChange={visible => { setOpen(visible); if (!visible) setSearch(""); }}
    loading={loading}
    notFoundContent={loading ? <div className="flex justify-center p-2"><Spin size="small" /></div>
      : error || (search.trim() ? "Brak pasujących kategorii. Zmień frazę lub ID." : "Wpisz nazwę produktu lub ID kategorii.")}
    options={choices.map(category => ({ value: category.id, label: category.name, category }))}
    optionRender={({ data }) => <div className="whitespace-normal break-words py-1">
      <div className="font-medium">{data.label} <span className="text-xs font-normal text-[var(--muted)]">#{data.value}</span></div>
      {data.category.path && <div className="text-xs text-[var(--muted)]">{data.category.path}</div>}
    </div>}
    labelRender={() => selected?.id === value ? selected.name + " · " + value : "ID " + value}
    onChange={id => {
      setSelected(choices.find(category => category.id === id));
      onChange(id || "");
    }}
  />;
}
