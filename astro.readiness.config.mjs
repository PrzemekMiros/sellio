import config from './astro.config.mjs';

// Isolate test builds and Vite caches from the developer's running server.
export default {
  ...config,
  cacheDir: './.astro/readiness',
  outDir: './.astro/readiness-dist',
  vite: { ...config.vite, cacheDir: './.astro/readiness-vite' },
};
