/** Only the local development server exposes the AI testing endpoints. */
export function isLocalAIEnvironment() {
  return import.meta.env.DEV && typeof location !== 'undefined'
    && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
}
