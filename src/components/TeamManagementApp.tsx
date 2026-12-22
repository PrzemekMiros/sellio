import { useEffect, useState } from 'react';
import { Alert, Avatar, Badge, Button, Card, Empty, Form, Input, List, Popconfirm, Select, Skeleton, Space, Tag, Tooltip, Typography } from 'antd';
import { CrownOutlined, DeleteOutlined, MailOutlined, ReloadOutlined, TeamOutlined, UserAddOutlined } from '@ant-design/icons';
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
  const [confirmingMember, setConfirmingMember] = useState('');
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});
  const discardRole = (id: string) => setRoleDrafts(current => { const next = { ...current }; delete next[id]; return next; });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string; source: string }>();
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
      setFeedback({ source: key, type: 'success', message: data.message || success });
      after?.();
      await load();
    } catch (error) { setFeedback({ source: key, type: 'error', message: error instanceof Error ? error.message : 'Nie udało się wykonać operacji.' }); }
    finally { setBusy(''); }
  };
  return <section className="team-ant min-w-0 [&_.ant-card-head-title]:!whitespace-normal [&_.ant-card-head-wrapper]:gap-3 [&_.ant-typography]:[overflow-wrap:anywhere]" aria-label="Zarządzanie użytkownikami">
    {feedback && feedback.source !== 'invite' && <Alert className="!mb-4" showIcon type={feedback.type} message={feedback.message} role="status" data-team-feedback />}
    <div className="team-ant-grid grid grid-cols-[minmax(280px,_360px)_minmax(0,_1fr)] gap-6 [align-items:start] [@media(max-width:1100px)]:grid-cols-[minmax(0,_1fr)]">
      <Card className="min-w-0" classNames={{ body: "max-[520px]:!p-4", header: "max-[520px]:!px-4" }} title={<Space><UserAddOutlined /><span>Zaproś użytkownika</span></Space>}>
        <Typography.Paragraph type="secondary">Użytkownik otrzyma link do ustawienia własnego hasła.</Typography.Paragraph>
        <Form form={form} layout="vertical" requiredMark={false} initialValues={{ role: 'member' }} disabled={Boolean(busy)} onFinish={values => void mutate('invite', 'POST', values, 'Zaproszenie zostało wysłane.', () => form.resetFields())} data-team-form>
          <Form.Item name="full_name" label="Imię i nazwisko" rules={[{ required: true, whitespace: true, min: 2, message: 'Podaj imię i nazwisko (minimum 2 znaki).' }]}><Input autoComplete="name" maxLength={120} placeholder="Np. Jan Kowalski" /></Form.Item>
          <Form.Item name="email" label="Adres e-mail" rules={[{ required: true, type: 'email', message: 'Podaj poprawny adres e-mail.' }]}><Input autoComplete="email" type="email" placeholder="jan@firma.pl" /></Form.Item>
          <Form.Item name="role" label="Rola" className="[&_.ant-form-item-extra]:!mt-2" extra="Administrator może zapraszać użytkowników i zarządzać zespołem."><Select options={roles} /></Form.Item>
          <Button type="primary" htmlType="submit" icon={<MailOutlined />} block loading={busy === 'invite'}>Wyślij zaproszenie</Button>
          {feedback?.source === 'invite' && <Alert className="!mt-4" showIcon type={feedback.type} message={feedback.message} role="status" data-team-feedback />}
        </Form>
      </Card>
      <Card className="min-w-0" classNames={{ body: "@container max-[520px]:!p-4", header: "max-[520px]:!px-4" }} title={<Space wrap><TeamOutlined /><span>Członkowie zespołu</span>{(members.length > 0 || (!loading && !loadError)) && <Tag className="!m-0" bordered={false}>{members.length}</Tag>}</Space>} extra={<Tooltip title="Odśwież listę" trigger={['hover', 'focus']}><Button type="text" icon={<ReloadOutlined />} aria-label="Odśwież listę członków" onClick={() => void load()} loading={loading} disabled={loading || Boolean(busy)} /></Tooltip>}>
        <Typography.Paragraph type="secondary" className="!mb-2">Zarządzaj rolami i dostępem do firmy.</Typography.Paragraph>
        {loadError && <Alert style={{ display: 'block', marginBottom: 16 }} type="error" showIcon message="Nie udało się pobrać zespołu" description={loadError} />}
        {loading && members.length === 0 ? <div className="[&>.ant-skeleton+.ant-skeleton]:mt-6" aria-label="Wczytywanie członków" aria-busy="true"><Skeleton active avatar paragraph={{ rows: 2 }} /><Skeleton active avatar paragraph={{ rows: 2 }} /></div> : (members.length > 0 || !loadError) && <List split={false} aria-busy={loading} rowKey="user_id" dataSource={members} locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak członków zespołu" /> }} renderItem={member => {
          const name = memberName(member);
          const invited = !member.last_sign_in_at && member.role !== 'owner';
          const roleChanged = member.canManage && roleDrafts[member.user_id] && roleDrafts[member.user_id] !== member.role;
          const initials = name === member.email ? name.charAt(0) : name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('');
          return <List.Item key={member.user_id} className="team-ant-member !grid grid-cols-[minmax(0,1fr)] @min-[480px]:grid-cols-[minmax(0,1fr)_234px] gap-x-6 gap-y-3 !py-5 !border-b !border-solid !border-border last:!border-b-0 last:!pb-0">
            <div className="flex min-w-0 items-start gap-3">
              <Avatar size={40} className="shrink-0 !bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] !text-accent !text-sm !font-semibold" aria-hidden="true">{initials.toUpperCase()}</Avatar>
              <div className="min-w-0 flex flex-col gap-1">
                <Typography.Text strong>{name}</Typography.Text>
                {name !== member.email && <Typography.Text type="secondary">{member.email}</Typography.Text>}
                <Badge status={invited ? 'warning' : 'success'} text={<span className="text-xs text-muted">{invited ? 'Oczekuje na dołączenie' : 'Aktywny'}</span>} />
              </div>
            </div>
            <div className="team-ant-actions flex min-w-0 flex-col gap-2">
              <span className="text-xs text-muted">Rola w zespole</span>
              <div className="flex min-w-0 items-center gap-2">
                {member.canManage ? <Select className="min-w-0 flex-1" aria-label={`Rola użytkownika ${name}`} value={roleDrafts[member.user_id] || member.role} options={roles} disabled={loading || Boolean(busy)} onChange={role => setRoleDrafts(current => ({ ...current, [member.user_id]: role }))} /> : <div className="flex h-[42px] items-center"><Tag className="!m-0" bordered={false} icon={member.role === 'owner' ? <CrownOutlined /> : undefined} color={member.role === 'owner' ? 'gold' : undefined}>{labels[member.role] || member.role}</Tag></div>}
                {member.canManage && <Popconfirm title={`Odebrać dostęp użytkownikowi „${name}”?`} description="Użytkownik utraci dostęp do tej firmy." okText="Usuń użytkownika" cancelText="Anuluj" okButtonProps={{ danger: true }} onOpenChange={open => setConfirmingMember(open ? member.user_id : '')} onConfirm={() => mutate(member.user_id, 'DELETE', { user_id: member.user_id }, 'Użytkownik został usunięty.')}>
                  <Tooltip title="Odbierz dostęp" open={confirmingMember === member.user_id ? false : undefined} trigger={['hover', 'focus']}><Button type="text" danger className="shrink-0 !text-muted hover:!text-danger focus-visible:!text-danger" icon={<DeleteOutlined />} aria-label={`Usuń użytkownika ${name}`} disabled={loading || Boolean(busy)} /></Tooltip>
                </Popconfirm>}
              </div>
              {roleChanged && <div className="flex flex-wrap gap-2">
                <Button type="primary" loading={busy === member.user_id} disabled={loading || Boolean(busy)} onClick={() => void mutate(member.user_id, 'PATCH', { user_id: member.user_id, role: roleDrafts[member.user_id] }, 'Rola została zmieniona.', () => discardRole(member.user_id))}>Zapisz rolę</Button>
                <Button disabled={Boolean(busy)} onClick={() => discardRole(member.user_id)}>Anuluj</Button>
              </div>}
              {invited && member.canManage && member.email && <Button icon={<MailOutlined />} disabled={loading || Boolean(busy)} onClick={() => void mutate(member.user_id, 'POST', { email: member.email, full_name: name.length >= 2 ? name : member.email, role: member.role }, 'Zaproszenie zostało wysłane ponownie.')}>Wyślij ponownie</Button>}
            </div>
          </List.Item>;
        }} />}
      </Card>
    </div>
  </section>;
}
export default function TeamManagementApp() { return <AdminAntProvider><TeamContent /></AdminAntProvider>; }
