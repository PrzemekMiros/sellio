export type AllegroTemplateSection = {
  id: string;
  type: 'text' | 'image' | 'product';
  width: 'full' | 'half';
  heading: string;
  content: string;
  imageSource: 'main' | 'gallery' | 'url' | 'image_1' | 'image_2' | 'image_3' | 'image_4' | 'image_5' | 'image_6' | 'image_7';
  imageUrl: string;
  imageAlt: string;
  fields: string[];
};

export type AllegroTemplate = {
  id: string;
  name: string;
  category: string;
  categoryAssignments?: AllegroTemplateCategory[];
  isDefault?: boolean;
  status: 'draft' | 'active';
  sections: AllegroTemplateSection[];
  createdAt?: string;
  updatedAt?: string;
};

export type AllegroTemplateCategory = {
  storeId: string;
  categoryId: string;
  categoryName: string;
  storeName?: string;
};

const allowedFields = new Set(['name', 'price', 'sku', 'manufacturer', 'parameters']);
const text = (value: unknown, limit: number) => String(value ?? '').trim().slice(0, limit);

export function productCategoryIds(product: Record<string, unknown> | undefined): string[] {
  if (!Array.isArray(product?.categories)) return [];
  return [...new Set(product.categories.map(category => {
    if (category && typeof category === 'object') {
      const item = category as Record<string, unknown>;
      return text(item.id ?? item.slug ?? item.name, 160);
    }
    return text(category, 160);
  }).filter(Boolean))];
}

export function templateMatchesProduct(template: AllegroTemplate, product: Record<string, unknown> | undefined, storeId: string | undefined): boolean {
  if (!storeId || !template.categoryAssignments?.length) return false;
  const categories = new Set(productCategoryIds(product));
  return template.categoryAssignments.some(assignment => assignment.storeId === storeId && categories.has(assignment.categoryId));
}

export function templateForProduct(templates: AllegroTemplate[], product: Record<string, unknown> | undefined, storeId: string | undefined): AllegroTemplate | undefined {
  const active = templates.filter(template => template.status === 'active');
  const selectedId = typeof product?.allegro_template_id === 'string' ? product.allegro_template_id.trim() : '';
  if (selectedId) {
    const selected = active.find(template => template.id === selectedId);
    if (!selected) throw new Error('Szablon wybrany w produkcie jest niedostępny lub nieaktywny. Wybierz aktywny szablon w edycji produktu.');
    return selected;
  }
  return active.find(template => templateMatchesProduct(template, product, storeId))
    || active.find(template => template.isDefault)
    || active[0];
}

export function normalizeAllegroTemplate(input: unknown): AllegroTemplate {
  const value = input as Record<string, unknown>;
  const id = text(value?.id, 80);
  const name = text(value?.name, 100);
  const category = text(value?.category, 120);
  const categoryAssignments = Array.isArray(value?.categoryAssignments) ? value.categoryAssignments.map((entry): AllegroTemplateCategory => {
    const assignment = entry as Record<string, unknown>;
    const storeId = text(assignment.storeId, 120);
    const categoryId = text(assignment.categoryId, 160);
    const categoryName = text(assignment.categoryName, 200);
    if (!storeId || !categoryId || !categoryName) throw new Error('Przypisanie szablonu do kategorii jest nieprawidłowe.');
    return { storeId, categoryId, categoryName, ...(text(assignment.storeName, 160) ? { storeName: text(assignment.storeName, 160) } : {}) };
  }).slice(0, 100) : [];
  const status = value?.status === 'active' ? 'active' : 'draft';
  const isDefault = status === 'active' && value?.isDefault === true;
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(id)) throw new Error('Nieprawidłowy identyfikator szablonu.');
  if (!name) throw new Error('Nazwa szablonu jest wymagana.');
  if (!Array.isArray(value?.sections) || !value.sections.length) throw new Error('Dodaj przynajmniej jedną sekcję szablonu.');
  if (value.sections.length > 24) throw new Error('Szablon może zawierać maksymalnie 24 sekcje.');
  const sections = value.sections.map((entry, index): AllegroTemplateSection => {
    const section = entry as Record<string, unknown>;
    const type = ['text', 'image', 'product'].includes(String(section.type)) ? section.type as AllegroTemplateSection['type'] : 'text';
    const sectionId = text(section.id, 80) || `section-${index + 1}`;
    const imageSource = ['main', 'gallery', 'url', 'image_1', 'image_2', 'image_3', 'image_4', 'image_5', 'image_6', 'image_7'].includes(String(section.imageSource)) ? section.imageSource as AllegroTemplateSection['imageSource'] : 'main';
    const width = section.width === 'half' ? 'half' : 'full';
    const imageUrl = text(section.imageUrl, 2000);
    if (type === 'image' && imageSource === 'url' && imageUrl) {
      let url: URL;
      try { url = new URL(imageUrl); } catch { throw new Error('Adres obrazu jest nieprawidłowy.'); }
      if (url.protocol !== 'https:') throw new Error('Adres obrazu musi używać HTTPS.');
    }
    return {
      id: sectionId,
      type,
      width,
      heading: text(section.heading, 160),
      content: text(section.content, 12_000),
      imageSource,
      imageUrl,
      imageAlt: text(section.imageAlt, 300),
      fields: Array.isArray(section.fields) ? section.fields.map(String).filter(field => allowedFields.has(field)).slice(0, 5) : [],
    };
  });
  return { id, name, category, categoryAssignments, isDefault, status, sections };
}
