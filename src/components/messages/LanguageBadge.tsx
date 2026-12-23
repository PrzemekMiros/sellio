import { languageNames, type SourceLanguage } from '../../lib/message-languages';
import { messageLayout } from '../ui/allegro-messages-layout';
const countryCodes = { sk: 'sk', ro: 'ro', nl: 'nl', uk: 'ua', bg: 'bg', lt: 'lt', sv: 'se', pt: 'pt' } as const;

export default function LanguageBadge({ language }: { language: SourceLanguage }) {
  const country = language in countryCodes ? countryCodes[language as keyof typeof countryCodes] : undefined;
  const label = languageNames[language];
  return <span className={`am-language-badge ${messageLayout["am-language-badge"]} inline-flex items-center gap-[6px]`} title={`Język: ${label}`}>
    {language === 'pl' ? <svg viewBox="0 0 30 20" aria-hidden="true"><path fill="#fff" d="M0 0h30v10H0z" /><path fill="#dc143c" d="M0 10h30v10H0z" /></svg>
      : language === 'en' ? <svg viewBox="0 0 30 20" aria-hidden="true"><path fill="#012169" d="M0 0h30v20H0z" /><path stroke="#fff" strokeWidth="5" d="m0 0 30 20M30 0 0 20" /><path stroke="#c8102e" strokeWidth="2" d="m0 0 30 20M30 0 0 20" /><path stroke="#fff" strokeWidth="7" d="M15 0v20M0 10h30" /><path stroke="#c8102e" strokeWidth="4" d="M15 0v20M0 10h30" /></svg>
      : language === 'de' ? <svg viewBox="0 0 30 20" aria-hidden="true"><path fill="#000" d="M0 0h30v7H0z" /><path fill="#d00" d="M0 7h30v6H0z" /><path fill="#ffce00" d="M0 13h30v7H0z" /></svg>
      : language === 'fr' ? <svg viewBox="0 0 30 20" aria-hidden="true"><path fill="#002395" d="M0 0h10v20H0z" /><path fill="#fff" d="M10 0h10v20H10z" /><path fill="#ed2939" d="M20 0h10v20H20z" /></svg>
      : language === 'it' ? <svg viewBox="0 0 30 20" aria-hidden="true"><path fill="#009246" d="M0 0h10v20H0z" /><path fill="#fff" d="M10 0h10v20H10z" /><path fill="#ce2b37" d="M20 0h10v20H20z" /></svg>
      : language === 'cs' ? <svg viewBox="0 0 30 20" aria-hidden="true"><path fill="#fff" d="M0 0h30v10H0z" /><path fill="#d7141a" d="M0 10h30v10H0z" /><path fill="#11457e" d="M0 0l15 10L0 20z" /></svg>
      : language === 'hu' ? <svg viewBox="0 0 30 21" aria-hidden="true"><path fill="#ce2939" d="M0 0h30v7H0z" /><path fill="#fff" d="M0 7h30v7H0z" /><path fill="#477050" d="M0 14h30v7H0z" /></svg>
      : language === 'es' ? <svg viewBox="0 0 30 20" aria-hidden="true"><path fill="#aa151b" d="M0 0h30v20H0z" /><path fill="#f1bf00" d="M0 5h30v10H0z" /></svg>
      : country ? <img src={`/images/message-flags/${country}.svg`} alt="" width={21} height={14} className="h-[14px] w-[21px] rounded-[2px] shadow-[0_0_0_1px_var(--border)]" />
      : <span aria-hidden="true">🌐</span>}
    {language === 'other' ? label : language === 'cs' ? 'CZ' : (country || language).toUpperCase()}
  </span>;
}
