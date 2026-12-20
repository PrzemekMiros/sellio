import { useEffect, useState, useSyncExternalStore } from 'react';
import { Avatar, Badge, Button, Divider, Dropdown, Space, Tag, Tooltip, Typography, type TooltipProps } from 'antd';
import { BellOutlined, LogoutOutlined, MoonOutlined, RobotOutlined, SettingOutlined, SunOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authClient, isLocalPreview } from '../lib/auth';
import { getUserDisplay, getServerUserDisplay, subscribeUserDisplay } from '../lib/admin-user-display';

const actionTooltip: TooltipProps = {
  placement: 'bottom',
  arrow: false,
  mouseEnterDelay: 0.35,
  mouseLeaveDelay: 0.1,
  trigger: ['hover', 'focus'],
  classNames: { root: 'admin-topbar-tooltip' },
};

export default function AdminTopbarActions() {
  const userDisplay = useSyncExternalStore(subscribeUserDisplay, getUserDisplay, getServerUserDisplay);
  const [dark, setDark] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.dataset.theme === 'dark');
  }, []);

  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    setDark(next === 'dark');
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('sellio-admin-theme', next); } catch { /* Storage is optional. */ }
  };

  const logout = async () => {
    if (loggingOut) return;
    if (isLocalPreview()) { location.assign('/'); return; }
    setLoggingOut(true);
    try {
      const client = authClient();
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error && (await client.auth.getSession()).data.session) throw error;
      localStorage.removeItem('sellio-product-view');
      localStorage.removeItem('sellio-inventory-sync');
      sessionStorage.removeItem('sellnexo-active-organization');
      location.replace('/logowanie');
    } catch { setLoggingOut(false); }
  };

  const accountItems = [
    { key: 'settings', icon: <SettingOutlined />, label: <a href="/admin/ustawienia/dane-konta">Ustawienia konta</a> },
    ...(!isLocalPreview() ? [{ key: 'organization', label: 'Zmień firmę', onClick: () => { sessionStorage.removeItem('sellnexo-active-organization'); location.reload(); } }] : []),
    { type: 'divider' as const },
    { key: 'logout', icon: <LogoutOutlined />, danger: true, label: loggingOut ? 'Wylogowywanie…' : isLocalPreview() ? 'Zakończ podgląd' : 'Wyloguj się', onClick: () => void logout() },
  ];

  return <AdminAntProvider>
    <Space className="admin-topbar-actions" size="middle" align="center">
      <Tag className="admin-topbar-demo"><span aria-hidden="true" />Wersja demonstracyjna</Tag>
      <Tooltip {...actionTooltip} title="Asystent AI"><Button type="text" shape="circle" aria-label="Asystent AI" icon={<RobotOutlined />} /></Tooltip>
      <Badge dot offset={[-3, 3]}><Tooltip {...actionTooltip} title="Powiadomienia"><Button type="text" shape="circle" aria-label="Powiadomienia" icon={<BellOutlined />} /></Tooltip></Badge>
      <Tooltip {...actionTooltip} title={dark ? 'Tryb jasny' : 'Tryb ciemny'}><Button type="text" shape="circle" aria-label={dark ? 'Włącz tryb jasny' : 'Włącz tryb ciemny'} onClick={toggleTheme} icon={dark ? <SunOutlined /> : <MoonOutlined />} /></Tooltip>
      <Divider type="vertical" />
      <Typography.Text className="admin-topbar-user-name text-right" data-user-name>{userDisplay.name}</Typography.Text>
      <Dropdown menu={{ items: accountItems }} trigger={['click']} placement="bottomRight">
        <Button type="text" shape="circle" aria-label="Menu konta"><Avatar size={32} gap={3} style={{ flexShrink: 0, fontSize: userDisplay.initials.length > 2 ? 10 : 12 }} className="admin-topbar-avatar" data-user-avatar aria-label={userDisplay.name} src={userDisplay.avatar ? <img src={userDisplay.avatar} alt="" referrerPolicy="no-referrer" /> : undefined}>{userDisplay.initials}</Avatar></Button>
      </Dropdown>
    </Space>
  </AdminAntProvider>;
}
