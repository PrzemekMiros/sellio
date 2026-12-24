import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@astrojs/react';
import localMessageTranslations from './scripts/local-message-translations.mjs';

export default defineConfig({
  site: 'https://sellnexo.pl',
  // Accept both URL forms locally; canonical links and sitemap retain trailing slashes.
  output: 'static', trailingSlash: 'ignore', devToolbar: { enabled: false },
  vite: {
    plugins: [tailwindcss(), localMessageTranslations()],
    server: {
      allowedHosts: [
        'open-discipline-painted-standings.trycloudflare.com'
    ]
  }
},
  integrations: [react(), {
    name: 'on-demand-dialogs',
    hooks: { 'astro:config:setup': ({ addClientDirective }) => {
      addClientDirective({ name: 'event', entrypoint: './src/lib/client-event.ts' });
    } },
  }, {
    name: 'validate-public-supabase-config',
    hooks: {
      'astro:build:start': () => {
        const env = loadEnv('production', process.cwd(), 'PUBLIC_');
        const url = env.PUBLIC_SUPABASE_URL;
        const key = env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
        // Reject masked configuration values from build environments.
        // Never ship those placeholders as browser configuration.
        if (url) {
          let valid = false;
          try { valid = ['http:', 'https:'].includes(new URL(url).protocol) && !url.includes('*'); } catch {}
          if (!valid) throw new Error('PUBLIC_SUPABASE_URL musi być pełnym adresem HTTP/HTTPS, a nie zamaskowaną wartością. Zbuduj aplikację z prawidłową konfiguracją.');
        }
        if (key?.includes('*')) throw new Error('PUBLIC_SUPABASE_PUBLISHABLE_KEY jest zamaskowany. Kompilacja przerwana; użyj prawidłowego klucza publicznego.');
      },
    },
  }],
});

