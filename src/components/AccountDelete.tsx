import { SettingsCard } from './ui/SettingsUI';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Form, Input, Modal, Tag, Typography } from 'antd';
import type { InputRef } from 'antd';
import { CheckCircleOutlined, DeleteOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import { accessToken, authClient, isLocalPreview, isDemo } from '../lib/auth';

async function accountRequest(method: 'GET' | 'DELETE', body?: object) {
  // Irreversible operations must never use the automatic retry wrapper.
  const response = await fetch('/api/account', { method, signal: AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || 'Nie udało się potwierdzić wyniku operacji. Odśwież stronę, aby sprawdzić stan konta.');
  return result;
}
export default function AccountDelete() {
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const emailRef = useRef<InputRef>(null);
  const [confirmedEmail, setConfirmedEmail] = useState('');
  const [email, setEmail] = useState('');
  const [checked, setChecked] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [usersLink, setUsersLink] = useState('/admin/uzytkownicy/');
  useEffect(() => { if (isDemo()) setUsersLink('/demo/uzytkownicy/'); }, []);
  const valid = Boolean(confirmedEmail && email.trim().toLowerCase() === confirmedEmail.toLowerCase() && checked);
  const prepare = async () => {
    if (isLocalPreview()) { setStatus('Usuwanie konta jest wyłączone w podglądzie lokalnym.'); return; }
    setChecking(true); setStatus('');
    try {
      const state = await accountRequest('GET');
      if (!state?.canDelete || typeof state.email !== 'string') throw new Error('Nie udało się potwierdzić uprawnień do usunięcia konta.');
      setConfirmedEmail(state.email); setEmail(''); setChecked(false); setError(''); setOpen(true);
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Nie udało się sprawdzić konta.'); }
    finally { setChecking(false); }
  };
  const remove = async () => {
    if (!valid || deletingRef.current || isLocalPreview()) return;
    deletingRef.current = true; setDeleting(true); setError('');
    try {
      const result = await accountRequest('DELETE', { email: email.trim(), confirmation: 'DELETE_MY_ACCOUNT' });
      if (result?.deleted !== true) throw new Error('Serwer nie potwierdził usunięcia konta. Odśwież stronę i sprawdź jego stan.');
      await authClient().auth.signOut({ scope: 'local' }).catch(() => {});
      try { localStorage.removeItem('sellio-auth-session'); } catch { /* Storage may be disabled. */ }
      location.replace('/logowanie/?konto=usuniete');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Nie udało się potwierdzić usunięcia konta.');
      setChecked(false); setDeleting(false); deletingRef.current = false;
    }
  };
  return <>
    <SettingsCard account id="usun-konto" className="account-ant-danger scroll-mt-6" title={<div className="flex items-center gap-3 py-2"><ExclamationCircleOutlined className="shrink-0 !text-xl !text-[var(--danger)]" /><Typography.Text strong>Usuń konto główne</Typography.Text></div>} extra={<Tag color="error" className="!m-0">Operacja nieodwracalna</Tag>}>
      <Typography.Paragraph type="secondary" className="!mb-5">Zamknięcie konta trwale usuwa Twoją firmę i jej dane z Sellnexo. Sprawdź zakres operacji przed przejściem dalej.</Typography.Paragraph>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="min-w-0 rounded-lg border border-[var(--border)] p-4" aria-labelledby="account-delete-removed">
          <div className="mb-3 flex items-center gap-2"><DeleteOutlined className="!text-[var(--danger)]" /><Typography.Text strong id="account-delete-removed">Usuniemy z Sellnexo</Typography.Text></div>
          <ul className="m-0 grid list-disc gap-2 pl-5 text-sm leading-6 marker:text-[var(--danger)]">
            <li>Konto główne i firmę</li>
            <li>Połączenia z integracjami, katalog i zamówienia</li>
            <li>Szkice ofert oraz ustawienia Sellnexo</li>
          </ul>
        </section>
        <section className="min-w-0 rounded-lg border border-[var(--border)] p-4" aria-labelledby="account-delete-retained">
          <div className="mb-3 flex items-center gap-2"><CheckCircleOutlined className="!text-[var(--muted)]" /><Typography.Text strong id="account-delete-retained">Pozostaną poza Sellnexo</Typography.Text></div>
          <ul className="m-0 grid list-disc gap-2 pl-5 text-sm leading-6 marker:text-[var(--muted)]">
            <li>Aktywne oferty w Allegro</li>
            <li>Dane w połączonych sklepach</li>
            <li>Zgody udzielone w tych usługach — możesz cofnąć je w ich ustawieniach</li>
          </ul>
        </section>
      </div>
      <Alert className="!mt-5" type="warning" showIcon message="Przed usunięciem konta" description={<>Jeśli masz współpracowników, najpierw usuń ich dostęp w sekcji <Typography.Link href={usersLink}>Użytkownicy</Typography.Link>. Konto główne może usunąć właściciel jednej firmy.</>} />
      <div className="mt-6 flex flex-col gap-4 border-t border-[var(--border)] pt-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 max-w-2xl"><Typography.Text strong>Najpierw potwierdzenie</Typography.Text><Typography.Paragraph type="secondary" className="!mb-0 !mt-1">W kolejnym oknie wpiszesz adres e-mail i potwierdzisz usunięcie. Ten przycisk nie usuwa konta.</Typography.Paragraph></div>
        <Button danger className="!h-auto min-h-10 shrink-0 !whitespace-normal !py-2 max-sm:w-full" icon={<DeleteOutlined />} loading={checking} onClick={() => void prepare()} data-delete-account-open>Przejdź do usuwania konta</Button>
      </div>
      {status && <Alert className="mt-4" type="warning" showIcon message={status} role="status" data-delete-account-status />}
    </SettingsCard>
    <Modal title="Potwierdź usunięcie konta" open={open} centered width={560} className="account-delete-ant-modal" onCancel={() => { if (!deleting) setOpen(false); }} closable={!deleting} keyboard={!deleting} maskClosable={!deleting} afterOpenChange={visible => { if (visible) emailRef.current?.focus(); }} footer={null}>
      <Alert showIcon type="error" message="Ta operacja jest nieodwracalna" description="Usuniesz konto, firmę i dane przechowywane w Sellnexo. Po zakończeniu zostaniesz wylogowany. Nie odzyskasz usuniętych danych przez ponowną rejestrację." />
      <Form className="mt-6" layout="vertical" requiredMark={false} onFinish={() => void remove()} disabled={deleting} data-delete-account-form>
        <Form.Item label="Wpisz adres e-mail swojego konta" extra={<span>Wpisz dokładnie: <strong>{confirmedEmail}</strong></span>} htmlFor="account-delete-email"><Input ref={emailRef} id="account-delete-email" type="email" autoComplete="off" value={email} onChange={event => setEmail(event.target.value)} /></Form.Item>
        <Form.Item><Checkbox checked={checked} onChange={event => setChecked(event.target.checked)}>Rozumiem, że usunięcie jest trwałe i obejmuje dane mojej firmy w Sellnexo.</Checkbox></Form.Item>
        {error && <Alert type="error" showIcon message={error} role="status" />}
        {deleting && <Typography.Paragraph role="status">Usuwanie konta… Nie zamykaj tej strony.</Typography.Paragraph>}
        <div className="account-ant-modal-actions flex justify-end gap-3 mt-6 [@media(max-width:520px)]:[flex-direction:column-reverse]"><Button onClick={() => setOpen(false)} disabled={deleting}>Anuluj</Button><Button danger type="primary" htmlType="submit" disabled={!valid || deleting} loading={deleting}>Trwale usuń konto</Button></div>
      </Form>
    </Modal>
  </>;
}
