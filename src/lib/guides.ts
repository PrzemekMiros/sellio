import type { MarkdownInstance } from 'astro';

export interface GuideMeta {
  title: string;
  description: string;
  category: string;
  date: string;
  minutes: number;
  icon: string;
  featured?: boolean;
  cover?: { src: string; alt: string; caption?: string };
}

const entries = import.meta.glob<MarkdownInstance<GuideMeta>>('../content/poradnik/*.md', { eager: true });
export const guides = Object.entries(entries).map(([file, entry]) => {
  const slug = file.split('/').pop()!.replace(/\.md$/, '');
  return { ...entry, slug, href: `/poradnik/${slug}` };
}).sort((a, b) => b.frontmatter.date.localeCompare(a.frontmatter.date) || a.slug.localeCompare(b.slug, 'pl'));

export const formatGuideDate = (date: string) => new Intl.DateTimeFormat('pl-PL', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
}).format(new Date(`${date}T12:00:00Z`));
