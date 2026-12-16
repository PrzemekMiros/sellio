const editableProductFields = ['name', 'sku', 'regular_price', 'sale_price', 'price', 'stock_quantity', 'weight', 'height', 'width', 'length', 'status', 'description', 'short_description', 'images', 'allegro_template_id', 'description_additional_1', 'description_additional_2', 'description_additional_3', 'description_additional_4'] as const;

export function productUpdate(input: Record<string, unknown>) {
  const update: Record<string, unknown> = {};
  for (const field of editableProductFields) {
    if (!(field in input)) continue;
    const value = input[field];
    if (field === 'images') {
      if (!Array.isArray(value) || value.length > 16) throw new Error('Galeria może zawierać maksymalnie 16 zdjęć.');
      const seen = new Set<string>();
      update.images = value.map((image: any) => {
        if (!image || typeof image !== 'object' || typeof image.url !== 'string' || image.url.length > 2048) throw new Error('Nieprawidłowe zdjęcie w galerii.');
        let url: URL; try { url = new URL(image.url); } catch { throw new Error('Zdjęcie musi mieć poprawny adres URL.'); }
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || seen.has(url.href)) throw new Error('Zdjęcia muszą mieć unikalne, poprawne adresy URL.');
        seen.add(url.href);
        if (image.alt !== undefined && (typeof image.alt !== 'string' || image.alt.length > 500)) throw new Error('Tekst alternatywny zdjęcia może mieć maksymalnie 500 znaków.');
        if (image.uploaded !== undefined && typeof image.uploaded !== 'boolean') throw new Error('Nieprawidłowe źródło zdjęcia.');
        return { ...(image.id != null ? { id: String(image.id).slice(0, 100) } : {}), url: url.href, ...(image.alt ? { alt: image.alt } : {}), ...(image.uploaded ? { uploaded: true } : {}) };
      });
    } else if (field === 'stock_quantity') {
      if (value !== null && (!Number.isInteger(value) || Number(value) < 0)) throw new Error('Stan magazynowy musi być liczbą całkowitą nie mniejszą od zera.');
      update[field] = value;
    } else if (['weight', 'height', 'width', 'length'].includes(field)) {
      if (value !== null && (typeof value !== 'string' || value.trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0)) throw new Error('Wymiary produktu muszą być nieujemnymi liczbami.');
      update[field] = value === '' ? null : value;
    } else if (field === 'status') {
      if (!['publish', 'draft', 'private', 'pending'].includes(String(value))) throw new Error('Nieprawidłowy status produktu.');
      update[field] = value;
    } else {
      if (value !== null && typeof value !== 'string') throw new Error('Nieprawidłowy format produktu.');
      update[field] = value === '' ? null : value;
    }
  }
  return update;
}
