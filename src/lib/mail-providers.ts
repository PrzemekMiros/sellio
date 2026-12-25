export const providers = {
  ovh: { label: 'OVH', imapHost: 'imap.mail.ovh.net', smtpHost: 'smtp.mail.ovh.net' },
  o2: { label: 'o2', imapHost: 'poczta.o2.pl', smtpHost: 'poczta.o2.pl' },
  nazwa: { label: 'nazwa.pl', imapHost: 'imap.nazwa.pl', smtpHost: 'smtp.nazwa.pl' },
  seohost: { label: 'SEOHOST', imapHost: 'imap.seohost.pl', smtpHost: 'smtp.seohost.pl' },
  custom: { label: 'Inny dostawca', imapHost: '', smtpHost: '' },
} as const;
export type Provider = keyof typeof providers;
export type MailConfig = {
  email: string; provider: Provider;
  imapHost: string; smtpHost: string; imapPort: number; smtpPort: number;
};
