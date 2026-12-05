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
  status: 'draft' | 'active';
  sections: AllegroTemplateSection[];
  createdAt?: string;
  updatedAt?: string;
};

const allowedFields = new Set(['name', 'price', 'sku', 'manufacturer', 'parameters']);
const text = (value: unknown, limit: number) => String(value ?? '').trim().slice(0, limit);

export function normalizeAllegroTemplate(input: unknown): AllegroTemplate {
  const value = input as Record<string, unknown>;
  const id = text(value?.id, 80);
  const name = text(value?.name, 100);
  const category = text(value?.category, 120);
  const status = value?.status === 'active' ? 'active' : 'draft';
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
  return { id, name, category, status, sections };
}
