import { SettingsCard, SettingsProvider } from './ui/SettingsUI';
import { useEffect, useState } from 'react';
import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import { LockOutlined, SaveOutlined, UserOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import AccountDelete from './AccountDelete';
import { authClient, databaseFetch, isLocalPreview } from '../lib/auth';
import { updateUserDisplay } from '../lib/admin-user-display';

type Feedback = { type: 'success' | 'error' | 'info'; message: string };
const errorText = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
function AccountContent() {
  const [profile] = Form.useForm();
  const [password] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<Feedback>();
  const [passwordFeedback, setPasswordFeedback] = useState<Feedback>();
  const load = async () => {
    setLoading(true); setLoadError('');
    try {
      if (isLocalPreview()) { profile.setFieldsValue({ email: 'podglad@sellio.local', full_name: 'Podgląd lokalny' }); return; }
      const { data, error } = await authClient().auth.getUser();
      if (error || !data.user) throw error || new Error('Nie udało się pobrać danych konta.');
      profile.setFieldsValue({ email: data.user.email || '', full_name: String(data.user.user_metadata?.full_name || '') });
    } catch (error) { setLoadError(errorText(error, 'Nie udało się pobrać danych konta.')); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const saveProfile = async (values: { full_name: string }) => {
    if (isLocalPreview()) { setProfileFeedback({ type: 'info', message: 'Zapisywanie jest wyłączone w podglądzie lokalnym.' }); return; }
    setProfileBusy(true); setProfileFeedback(undefined);
    try {
      const fullName = values.full_name.trim();
      const { data, error } = await authClient().auth.updateUser({ data: { full_name: fullName } });
      if (error) throw error;
      if (data.user?.id) await databaseFetch(`profiles?id=eq.${encodeURIComponent(data.user.id)}`, { method: 'PATCH', body: JSON.stringify({ full_name: fullName }) }).catch(() => {});
      updateUserDisplay({ name: fullName, initials: fullName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'M' });
      setProfileFeedback({ type: 'success', message: 'Dane konta zostały zapisane.' });
    } catch (error) { setProfileFeedback({ type: 'error', message: errorText(error, 'Nie udało się zapisać danych.') }); }
    finally { setProfileBusy(false); }
  };
  const savePassword = async (values: { password: string }) => {
    if (isLocalPreview()) { setPasswordFeedback({ type: 'info', message: 'Zmiana hasła jest wyłączona w podglądzie lokalnym.' }); return; }
    setPasswordBusy(true); setPasswordFeedback(undefined);
    try {
      const { error } = await authClient().auth.updateUser({ password: values.password });
      if (error) throw error;
      password.resetFields(); setPasswordFeedback({ type: 'success', message: 'Hasło zostało zmienione.' });
    } catch (error) { setPasswordFeedback({ type: 'error', message: errorText(error, 'Nie udało się zmienić hasła.') }); }
    finally { setPasswordBusy(false); }
  };
  return <section className="account-ant grid gap-6 min-w-0" aria-label="Ustawienia konta">
    {loadError && <Alert showIcon type="error" message={loadError} action={<Button onClick={() => void load()}>Spróbuj ponownie</Button>} />}
    <div className="account-ant-grid grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-6 [@media(max-width:800px)]:grid-cols-[minmax(0,_1fr)]">
      <SettingsCard account title={<Space><UserOutlined /><span>Dane konta</span></Space>}>
        <Typography.Paragraph type="secondary">Twoje imię i nazwisko widoczne w panelu oraz dla współpracowników.</Typography.Paragraph>
        <Form form={profile} name="account-profile" layout="vertical" requiredMark={false} disabled={loading || profileBusy || Boolean(loadError)} onFinish={saveProfile} data-profile-form aria-busy={loading || profileBusy}>
          <Form.Item name="email" label="Adres e-mail"><Input type="email" readOnly autoComplete="email" data-account-email /></Form.Item>
          <Form.Item name="full_name" label="Imię i nazwisko" rules={[{ required: true, transform: value => value?.trim(), min: 2, max: 120, message: 'Imię i nazwisko musi mieć od 2 do 120 znaków.' }]}><Input maxLength={120} autoComplete="name" data-account-fullname /></Form.Item>
          <Button color="primary" variant="outlined" className="min-w-[154px] !px-5" htmlType="submit" icon={<SaveOutlined />} loading={profileBusy}>Zapisz dane</Button>
        </Form>
        {profileFeedback && <Alert className="mt-4" {...profileFeedback} showIcon role="status" data-profile-feedback />}
      </SettingsCard>
      <SettingsCard account title={<Space><LockOutlined /><span>Zmiana hasła</span></Space>}>
        <Typography.Paragraph type="secondary">Ustaw nowe hasło do swojego konta Sellnexo (minimum 8 znaków).</Typography.Paragraph>
        <Form form={password} name="account-password" layout="vertical" requiredMark={false} disabled={passwordBusy || loading} onFinish={savePassword} data-password-change-form>
          <Form.Item name="password" label="Nowe hasło" rules={[{ required: true, min: 8, message: 'Hasło musi mieć minimum 8 znaków.' }]}><Input.Password autoComplete="new-password" /></Form.Item>
          <Form.Item name="confirm_password" label="Powtórz hasło" dependencies={['password']} rules={[{ required: true, message: 'Powtórz nowe hasło.' }, ({ getFieldValue }) => ({ validator: (_, value) => !value || value === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('Hasła muszą być takie same.')) })]}><Input.Password autoComplete="new-password" /></Form.Item>
          <Button className="min-w-[154px] !px-5" htmlType="submit" icon={<LockOutlined />} loading={passwordBusy}>Zmień hasło</Button>
        </Form>
        {passwordFeedback && <Alert className="mt-4" {...passwordFeedback} showIcon role="status" data-password-feedback />}
      </SettingsCard>
    </div>
    <AccountDelete />
  </section>;
}
export default function AccountSettingsApp() { return <AdminAntProvider><SettingsProvider account><AccountContent /></SettingsProvider></AdminAntProvider>; }
