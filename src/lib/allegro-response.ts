export async function readAllegroResponse(response: Response, write = false) {
  let raw = '';
  let data: any;
  try { raw = await response.text(); data = JSON.parse(raw); } catch { /* Gateways may return HTML, empty or interrupted responses. */ }
  const valid = data !== null && typeof data === 'object' && !Array.isArray(data);
  if (response.ok && valid) return data;
  const timeout = [408, 504].includes(response.status) || /inactivity timeout|gateway timeout|task timed out/i.test(raw);
  const provided = valid && (typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : '');
  let message = timeout ? `Przekroczono czas oczekiwania na odpowiedź serwera (HTTP ${response.status}).`
    : provided || `Serwer zwrócił ${valid ? 'błąd' : 'nieprawidłową odpowiedź zamiast JSON'} (HTTP ${response.status}).`;
  const uncertain = write && (!valid || response.status >= 500 || timeout);
  if (uncertain) message += ' Wynik zapisu jest niepewny. Sprawdź status oferty na Allegro przed ponowną próbą.';
  throw Object.assign(new Error(message), { status: valid ? response.status : 502, httpStatus: response.status, uncertain });
}
