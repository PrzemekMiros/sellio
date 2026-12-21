/** Allegro public.v1 returns at most 20 records per request. Never treat a failed page as a complete inbox. */
export async function allAllegroMessagePages<T extends { id: string }>(
  readPage: (offset: number) => Promise<unknown>,
  field: 'threads' | 'messages',
  onProgress?: (count: number, rows: T[]) => void,
  initialRows: T[] = [],
): Promise<T[]> {
  const rows = new Map<string, T>(initialRows.map(item => [item.id, item]));
  for (let offset = initialRows.length; ; offset += 20) {
    const data = await readPage(offset) as Record<string, unknown> | null;
    const page = data?.[field];
    if (!Array.isArray(page) || page.length > 20 || page.some(item => !item || typeof item.id !== 'string' || !item.id)) {
      throw new Error('Allegro zwróciło nieprawidłową stronę wiadomości. Odśwież i spróbuj ponownie.');
    }
    const before = rows.size;
    for (const item of page as T[]) if (!rows.has(item.id)) rows.set(item.id, item);
    onProgress?.(rows.size, [...rows.values()]);
    if (page.length < 20) return [...rows.values()];
    if (rows.size === before) throw new Error('Allegro powtarza tę samą stronę. Nie udało się pobrać całej listy wiadomości. Spróbuj ponownie.');
  }
}
