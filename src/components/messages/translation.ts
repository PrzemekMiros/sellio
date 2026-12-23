import { replyLanguages, sourceLanguages, type MessageLanguage, type SourceLanguage } from '../../lib/message-languages';
import { authenticatedFetch } from '../../lib/auth';
import { isPolishMessage } from '../../lib/polish-message.mjs';
import { isLocalAIEnvironment } from '../../lib/local-ai';
import { replyTemplates } from './reply-templates';

export type Translation = { text: string; sourceLanguage: SourceLanguage };
export type Translate = (text: string, target: MessageLanguage) => Promise<Translation>;
export const demoPolishReply = replyTemplates[0].text;
export const replyLanguageLabels = { en: 'po angielsku', cs: 'po czesku', de: 'po niemiecku', fr: 'po francusku', it: 'po włosku', hu: 'po węgiersku', es: 'po hiszpańsku',
  sk: 'po słowacku',
  ro: 'po rumuńsku',
  nl: 'po niderlandzku',
  uk: 'po ukraińsku',
  bg: 'po bułgarsku',
  lt: 'po litewsku',
  sv: 'po szwedzku',
  pt: 'po portugalsku',
};
const demoReplies = replyTemplates[0].translations;
const examples: Record<string, string> = {
  [demoReplies.de]: demoPolishReply,
  [demoReplies.fr]: demoPolishReply,
  'Bonjour, le tuyau de jardin est arrivé, mais il manque un raccord.': 'Dzień dobry, wąż ogrodowy dotarł, ale brakuje jednej złączki.',
  'Bonjour ! Vérifiez le petit carton au fond de la boîte. Le second raccord est emballé séparément.': 'Dzień dobry! Proszę sprawdzić małe tekturowe opakowanie na dnie pudełka. Druga złączka jest zapakowana osobno.',
  'Je l’ai trouvé ! Tout est complet. Merci pour votre réponse rapide.': 'Znalazłem! Wszystko jest kompletne. Dziękuję za szybką odpowiedź.',
  'Avec plaisir ! Profitez bien de votre nouvel équipement de jardin.': 'Proszę bardzo! Życzymy przyjemnego korzystania z nowego sprzętu ogrodowego.',
  'Thank you for your message. I will check the details and get back to you with specific information.': demoPolishReply,
  'Hello! Does the GardenPro 40V lawn mower include a battery and charger?': 'Dzień dobry! Czy kosiarka GardenPro 40V zawiera akumulator i ładowarkę?',
  'Hello! Yes, this set includes one 40V battery and a charger.': 'Dzień dobry! Tak, zestaw zawiera jeden akumulator 40V i ładowarkę.',
  'Thank you! Can you also tell me the estimated delivery time to the UK?': 'Dziękuję! Czy mogę też poznać przewidywany czas dostawy do Wielkiej Brytanii?',
  'Hi, I received the garden gazebo, but I cannot find the assembly instructions.': 'Dzień dobry, otrzymałem altanę ogrodową, ale nie mogę znaleźć instrukcji montażu.',
  'Hi! Please check the small pocket inside the cover bag. The instructions are usually packed there.': 'Dzień dobry! Proszę sprawdzić małą kieszeń wewnątrz pokrowca. Zwykle jest tam zapakowana instrukcja.',
  'I checked the bag, but the pocket is empty. Could you send me the instructions?': 'Sprawdziłem pokrowiec, ale kieszeń jest pusta. Czy mogą Państwo przesłać instrukcję?',
  'Hello, the garden hose arrived today. One connector seems to be missing.': 'Dzień dobry, wąż ogrodowy dotarł dzisiaj. Wygląda na to, że brakuje jednej złączki.',
  'Hello! Could you check the small cardboard insert at the bottom of the box? The second connector is packed separately.': 'Dzień dobry! Czy mogą Państwo sprawdzić małą tekturową wkładkę na dnie pudełka? Druga złączka jest zapakowana osobno.',
  'Found it! Everything is complete. Thank you for your quick reply.': 'Znalazłem! Wszystko jest kompletne. Dziękuję za szybką odpowiedź.',
  'You are welcome! Enjoy your new garden equipment.': 'Proszę bardzo! Życzymy przyjemnego korzystania z nowego sprzętu ogrodowego.',
  'Guten Tag! Ist das Gartenmöbel-Set Verona auch in Grau erhältlich?': 'Dzień dobry! Czy zestaw mebli ogrodowych Verona jest dostępny również w kolorze szarym?',
  'Guten Tag! Ja, das Set ist in Grau verfügbar.': 'Dzień dobry! Tak, zestaw jest dostępny w kolorze szarym.',
  'Vielen Dank. Kann ich zwei Sets zusammen bestellen?': 'Dziękuję. Czy mogę zamówić dwa zestawy razem?',
};

// Per-mounted mailbox cache: no customer content in browser storage, no cross-account cache.
export function createTranslator(demo: boolean): Translate {
  const cache = new Map<string, Promise<Translation>>();
  return (text, target) => {
    const key = JSON.stringify([target, text]);
    const cached = cache.get(key);
    if (cached) return cached;
    const request = (async (): Promise<Translation> => {
      if (target === 'pl' && isPolishMessage(text)) return { text, sourceLanguage: 'pl' };
      if (demo) {
        const template = replyTemplates.find(item => item.text === text.trim());
        if (target !== 'pl' && template) return { text: template.translations[target], sourceLanguage: 'pl' };
        if (target === 'pl') {
          for (const item of replyTemplates) for (const language of replyLanguages) {
            if (item.translations[language] === text.trim()) return { text: item.text, sourceLanguage: language };
          }
        }
        if (target === 'pl' && examples[text]) return { text: examples[text], sourceLanguage: /^(Guten|Vielen)/.test(text) ? 'de' : /^(Bonjour|Je l|Avec plaisir|Merci pour)/.test(text) ? 'fr' : 'en' };
        if (!isLocalAIEnvironment()) throw new Error('Demo obsługuje gotowe tłumaczenia. Użyj „Wstaw odpowiedź”. Własne teksty wymagają skonfigurowanego Email responder w panelu.');
      }
      const response = await (demo ? fetch('/__local/ai/message-translations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, target }), signal: AbortSignal.timeout(35000),
      }) : authenticatedFetch('/v1/admin/ai/message-translations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, target }), signal: AbortSignal.timeout(35000),
      }));
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.text !== 'string' || !data.text.trim() || !sourceLanguages.includes(data.sourceLanguage)) throw new Error(data?.error || 'Nie udało się przetłumaczyć wiadomości. Spróbuj ponownie.');
      return data;
    })();
    cache.set(key, request);
    if (cache.size > 250) cache.delete(cache.keys().next().value!);
    void request.catch(() => { if (cache.get(key) === request) cache.delete(key); });
    return request;
  };
}
