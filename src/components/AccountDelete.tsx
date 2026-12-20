import { SettingsCard } from './ui/SettingsUI';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Col, Form, Input, Modal, Row, Tag, Typography } from 'antd';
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
    <SettingsCard account id="usun-konto" className="account-ant-danger scroll-mt-6 !border-[color-mix(in_srgb,var(--danger)_40%,var(--border))]" title={<div className="account-danger-heading flex items-center gap-[10px] [&>.anticon]:shrink-0 [&>.anticon]:!text-lg [&>.anticon]:!text-[var(--danger)] [&>span:not(.anticon)]:grid [&>span:not(.anticon)]:gap-0.5 [&_.ant-typography]:!m-0"><ExclamationCircleOutlined /><span><Typography.Text strong>Usuń konto główne</Typography.Text><Typography.Text type="secondary">Trwale zamknij swoją przestrzeń w Sellnexo.</Typography.Text></span></div>} extra={<Tag color="error">Nie można cofnąć</Tag>}>
      <Typography.Paragraph className="account-delete-intro max-w-[760px] my-[0_24px]">Przed rozpoczęciem sprawdź, które dane zostaną usunięte, a które pozostaną poza Sellnexo.</Typography.Paragraph>
      <Row gutter={[24, 16]}>
        <Col xs={24} md={12}><div className="account-delete-section-heading account-delete-section-heading-danger [&>.anticon]:!text-[var(--danger)] flex items-center gap-2 mb-[10px] [&>.anticon]:!text-base [&>.anticon]:!text-[var(--success)] [&_.ant-typography]:!m-0"><ExclamationCircleOutlined /><Typography.Title level={5}>Co zostanie usunięte?</Typography.Title></div><ul className="account-delete-list grid gap-2 m-0 p-0 list-none text-sm leading-[1.55] text-[var(--text)] [&>li]:relative [&>li]:ps-[18px] [&>li]:before:absolute [&>li]:before:start-0 [&>li]:before:top-[.55em] [&>li]:before:size-1.5 [&>li]:before:rounded-full [&>li]:before:bg-[var(--danger)] [&>li]:before:content-['']"><li>konto i firma;</li><li>połączenia, katalog i zamówienia;</li><li>szkice ofert oraz ustawienia Sellnexo.</li></ul></Col>
        <Col xs={24} md={12}><div className="account-delete-section-heading flex items-center gap-2 mb-[10px] [&>.anticon]:!text-base [&>.anticon]:!text-[var(--success)] [&_.ant-typography]:!m-0"><CheckCircleOutlined /><Typography.Title level={5}>Co pozostanie?</Typography.Title></div><ul className="account-delete-list account-delete-list-muted [&>li]:before:!bg-[var(--muted)] grid gap-2 m-0 p-0 list-none text-sm leading-[1.55] text-[var(--text)] [&>li]:relative [&>li]:ps-[18px] [&>li]:before:absolute [&>li]:before:start-0 [&>li]:before:top-[.55em] [&>li]:before:size-1.5 [&>li]:before:rounded-full [&>li]:before:bg-[var(--danger)] [&>li]:before:content-['']"><li>aktywne oferty w Allegro;</li><li>dane w połączonych sklepach;</li><li>zgody, które możesz cofnąć w ustawieniach tych usług.</li></ul></Col>
      </Row>
      <Alert className="account-delete-team-alert !mt-6 !block" type="warning" showIcon message="Masz współpracowników?" description={<>Najpierw usuń ich dostęp w sekcji <Typography.Link href={usersLink}>Użytkownicy</Typography.Link>. Konto główne może usunąć właściciel jednej firmy.</>} />
      <div className="account-ant-danger-footer flex items-center justify-between gap-6 my-[24px_0] pt-5 [@media(max-width:800px)]:flex-col [@media(max-width:800px)]:items-stretch border-t border-[var(--border)] [&>.ant-btn]:shrink-0"><div className="account-delete-next-step grid gap-1 max-w-[720px] [&_.ant-typography]:!m-0"><Typography.Text strong>Następny krok</Typography.Text><Typography.Text type="secondary">Potwierdzisz operację adresem e-mail. Konto nie zostanie usunięte po kliknięciu tego przycisku.</Typography.Text></div><Button danger className="min-w-[230px] !px-5" icon={<DeleteOutlined />} loading={checking} onClick={() => void prepare()} data-delete-account-open>Przejdź do usuwania konta</Button></div>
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
