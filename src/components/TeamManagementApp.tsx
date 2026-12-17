import { useEffect, useState } from 'react';
import { Alert, Avatar, Button, Card, Empty, Form, Input, List, Popconfirm, Select, Skeleton, Space, Tag, Typography } from 'antd';
import { DeleteOutlined, MailOutlined, ReloadOutlined, TeamOutlined, UserAddOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';

type Member = { user_id: string; email: string; role: string; profiles?: { full_name: string } | null; last_sign_in_at?: string | null; canManage: boolean };
type Invitation = { full_name: string; email: string; role: string };
const roles = [{ value: 'member', label: 'Współpracownik' }, { value: 'admin', label: 'Administrator' }];
const labels: Record<string, string> = { owner: 'Właściciel', admin: 'Administrator', member: 'Współpracownik' };
const memberName = (member: Member) => member.profiles?.full_name || member.email || 'Użytkownik';
async function request(method: string, payload?: object) {
  const response = await authenticatedFetch('/api/team', { method, headers: { 'Content-Type': 'application/json' }, ...(payload ? { body: JSON.stringify(payload) } : {}) });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Nie udało się wykonać operacji.');
  return data;
}

function TeamContent() {
  const [form] = Form.useForm<Invitation>();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});
  const discardRole = (id: string) => setRoleDrafts(current => { const next = { ...current }; delete next[id]; return next; });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string }>();
  const load = async () => {
    setLoading(true); setLoadError('');
    try { const data = await request('GET'); setMembers(data.members || []); }
    catch (error) { setLoadError(error instanceof Error ? error.message : 'Nie udało się pobrać zespołu.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const mutate = async (key: string, method: string, payload: object, success: string, after?: () => void) => {
    setBusy(key); setFeedback(undefined);
    try {
      const data = await request(method, payload);
      setFeedback({ type: 'success', message: data.message || success });
      after?.();
      await load();
    } catch (error) { setFeedback({ type: 'error', message: error instanceof Error ? error.message : 'Nie udało się wykonać operacji.' }); }
    finally { setBusy(''); }
  };
  return <section className="team-ant" aria-label="Zarządzanie użytkownikami">
    {feedback && <Alert showIcon type={feedback.type} message={feedback.message} role="status" data-team-feedback />}
    <div className="team-ant-grid">
      <Card title={<Space><UserAddOutlined /><span>Zaproś użytkownika</span></Space>}>
        <Typography.Paragraph type="secondary">Użytkownik otrzyma link do ustawienia własnego hasła.</Typography.Paragraph>
        <Form form={form} layout="vertical" requiredMark={false} initialValues={{ role: 'member' }} disabled={Boolean(busy)} onFinish={values => void mutate('invite', 'POST', values, 'Zaproszenie zostało wysłane.', () => form.resetFields())} data-team-form>
          <Form.Item name="full_name" label="Imię i nazwisko" rules={[{ required: true, whitespace: true, min: 2, message: 'Podaj imię i nazwisko (minimum 2 znaki).' }]}><Input autoComplete="name" maxLength={120} placeholder="Np. Jan Kowalski" /></Form.Item>
          <Form.Item name="email" label="Adres e-mail" rules={[{ required: true, type: 'email', message: 'Podaj poprawny adres e-mail.' }]}><Input autoComplete="email" type="email" placeholder="jan@firma.pl" /></Form.Item>
          <Form.Item name="role" label="Rola" extra="Administrator może zapraszać użytkowników i zarządzać zespołem."><Select options={roles} /></Form.Item>
          <Button type="primary" htmlType="submit" icon={<MailOutlined />} block loading={busy === 'invite'}>Wyślij zaproszenie</Button>
        </Form>
      </Card>
      <Card title={<Space wrap><TeamOutlined /><span>Członkowie zespołu</span>{!loading && !loadError && <Tag>{members.length}</Tag>}</Space>} extra={<Button icon={<ReloadOutlined />} aria-label="Odśwież listę członków" onClick={() => void load()} disabled={loading || Boolean(busy)} />}>
        {loadError && <Alert type="error" showIcon message="Nie udało się pobrać zespołu" description={loadError} />}
        {loading ? <div aria-label="Wczytywanie członków" aria-busy="true"><Skeleton active avatar paragraph={{ rows: 2 }} /><Skeleton active avatar paragraph={{ rows: 2 }} /></div> : !loadError && <List dataSource={members} locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak członków zespołu" /> }} renderItem={member => {
          const name = memberName(member);
          const invited = !member.last_sign_in_at && member.role !== 'owner';
          return <List.Item key={member.user_id} className="team-ant-member">
            <List.Item.Meta avatar={<Avatar size={36}>{name.trim().charAt(0).toUpperCase()}</Avatar>} title={name} description={<Space direction="vertical" size={4}>{name !== member.email && <Typography.Text type="secondary">{member.email}</Typography.Text>}<Tag color={invited ? 'warning' : 'success'}>{invited ? 'Oczekuje na dołączenie' : 'Aktywny'}</Tag></Space>} />
            <div className="team-ant-actions">
              {member.canManage ? <Select aria-label={`Rola użytkownika ${name}`} value={roleDrafts[member.user_id] || member.role} options={roles} disabled={loading || Boolean(busy)} onChange={role => setRoleDrafts(current => ({ ...current, [member.user_id]: role }))} /> : <Tag color={member.role === 'owner' ? 'orange' : undefined}>{labels[member.role] || member.role}</Tag>}
              {member.canManage && roleDrafts[member.user_id] && roleDrafts[member.user_id] !== member.role && <Space>
                <Button type="primary" loading={busy === member.user_id} disabled={loading || Boolean(busy)} onClick={() => void mutate(member.user_id, 'PATCH', { user_id: member.user_id, role: roleDrafts[member.user_id] }, 'Rola została zmieniona.', () => discardRole(member.user_id))}>Zapisz rolę</Button>
                <Button disabled={Boolean(busy)} onClick={() => discardRole(member.user_id)}>Anuluj</Button>
              </Space>}
              {invited && member.email && <Button icon={<MailOutlined />} disabled={Boolean(busy)} onClick={() => void mutate(member.user_id, 'POST', { email: member.email, full_name: name.length >= 2 ? name : member.email, role: member.role }, 'Zaproszenie zostało wysłane ponownie.')}>Wyślij ponownie</Button>}
              {member.canManage && <Popconfirm title={`Usunąć użytkownika „${name}”?`} description="Użytkownik utraci dostęp do firmy." okText="Usuń użytkownika" cancelText="Anuluj" okButtonProps={{ danger: true }} onConfirm={() => mutate(member.user_id, 'DELETE', { user_id: member.user_id }, 'Użytkownik został usunięty.')}>
                <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Usuń użytkownika ${name}`} disabled={Boolean(busy)}>Odbierz dostęp</Button>
              </Popconfirm>}
            </div>
          </List.Item>;
        }} />}
      </Card>
    </div>
  </section>;
}
export default function TeamManagementApp() { return <AdminAntProvider><TeamContent /></AdminAntProvider>; }
