import { AllegroOAuth } from '../lib/allegro-oauth.ts';

export default async () => {
  // Counts only: never log tokens, account data or OAuth responses.
  console.info('Allegro token maintenance', await new AllegroOAuth().maintain());
};
