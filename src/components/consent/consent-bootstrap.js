// This synchronous head script must precede any future Google measurement tags.
(() => {
  if (window.sellnexoConsent) return;
  const key = 'sellnexo-consent-v1';
  const duration = 180 * 24 * 60 * 60 * 1000;
  const empty = () => ({ preferences: false, analytics: false, marketing: false });
  const gpc = navigator.globalPrivacyControl === true;
  const normalize = value => ({ preferences: value.preferences === true, analytics: value.analytics === true, marketing: !gpc && value.marketing === true });
  const read = () => {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      if (value?.version !== 1 || !Number.isFinite(value.savedAt) || value.savedAt > Date.now() || Date.now() - value.savedAt >= duration) return null;
      if (!['preferences', 'analytics', 'marketing'].every(name => typeof value[name] === 'boolean')) return null;
      return normalize(value);
    } catch { return null; }
  };
  const signals = value => ({
    analytics_storage: value.analytics ? 'granted' : 'denied',
    ad_storage: value.marketing ? 'granted' : 'denied',
    ad_user_data: value.marketing ? 'granted' : 'denied',
    ad_personalization: value.marketing ? 'granted' : 'denied',
    functionality_storage: value.preferences ? 'granted' : 'denied',
    personalization_storage: value.preferences ? 'granted' : 'denied',
    security_storage: 'granted',
  });
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  window.gtag('consent', 'default', signals(empty()));
  let choice = read();
  if (choice) window.gtag('consent', 'update', signals(choice));
  window.sellnexoConsent = {
    gpc,
    get: () => choice ? { ...choice } : null,
    save(value) {
      choice = normalize(value);
      let persisted = true;
      try { localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: Date.now(), ...choice })); } catch { persisted = false; }
      window.gtag('consent', 'update', signals(choice));
      window.dispatchEvent(new CustomEvent('sellnexo:consent-change', { detail: { ...choice } }));
      return persisted;
    },
  };
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    choice = read();
    window.gtag('consent', 'update', signals(choice || empty()));
    window.dispatchEvent(new CustomEvent('sellnexo:consent-sync'));
  });
})();
