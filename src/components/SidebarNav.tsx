import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { ConfigProvider, Menu, theme, type MenuProps } from 'antd';
import {
  ApiOutlined, AppstoreOutlined, BarChartOutlined, BoxPlotOutlined, BulbOutlined,
  FileTextOutlined, HistoryOutlined, InfoCircleOutlined, MailOutlined,
  RollbackOutlined, SettingOutlined, ShopOutlined, ShoppingOutlined, TagOutlined,
  ThunderboltOutlined, TruckOutlined, UserOutlined,
} from '@ant-design/icons';
import { completedModuleSlugs, navigation, type Module, type NavigationItem } from '../config/modules';

interface Props { module: Module; basePath?: string }
const preferenceKey = 'sellnexo-sidebar-navigation';
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const iconMap: Record<string, ReactNode> = {
  activity: <HistoryOutlined />, bag: <ShoppingOutlined />, bolt: <ThunderboltOutlined />,
  box: <BoxPlotOutlined />, chart: <BarChartOutlined />, dashboard: <AppstoreOutlined />,
  file: <FileTextOutlined />, info: <InfoCircleOutlined />, layout: <AppstoreOutlined />,
  mail: <MailOutlined />, plug: <ApiOutlined />, return: <RollbackOutlined />,
  settings: <SettingOutlined />, sliders: <BulbOutlined />, store: <ShopOutlined />,
  tag: <TagOutlined />, truck: <TruckOutlined />, users: <UserOutlined />,
};

const groupKey = (item: NavigationItem) => item.children?.[0]?.slug.split('/')[0] || '';

function linkLabel(entry: Module, activeHref: string, basePath: string) {
  return <a href={entry.href.replace(/^\/admin/, basePath)} title={entry.name} aria-current={entry.href === activeHref ? 'page' : undefined}>{entry.name}</a>;
}

function buildItems(activeHref: string, basePath: string): NonNullable<MenuProps['items']> {
  const isPreparing = (entry: Module) => !completedModuleSlugs.has(entry.slug) && !(['ebay/wystawianie', 'ebay/oferty'].includes(entry.slug));
  const items: NonNullable<MenuProps['items']> = [];
  let section: string | undefined;
  let sectionItems: NonNullable<MenuProps['items']> | undefined;

  const add = (item: NavigationItem) => {
    const activeGroup = Boolean(item.children?.some(child => child.href === activeHref));
    const node = item.children ? {
      key: groupKey(item), icon: iconMap[item.icon], label: item.name,
      'data-nav-group': groupKey(item),
      className: [item.children.every(isPreparing) ? 'sidebar-menu-preparing' : '', activeGroup ? 'sidebar-menu-active-group' : ''].filter(Boolean).join(' ') || undefined,
      children: item.children.map(child => ({ key: child.href, label: linkLabel(child, activeHref, basePath), className: isPreparing(child) ? 'sidebar-menu-preparing' : undefined })),
    } : item.module ? {
      key: item.module.href, icon: iconMap[item.icon], label: linkLabel(item.module, activeHref, basePath),
      className: isPreparing(item.module) ? 'sidebar-menu-preparing' : undefined,
    } : null;
    if (!node) return;
    if (item.section) {
      if (section !== item.section) {
        section = item.section;
        sectionItems = [];
        items.push({ type: 'group', key: `section:${section}`, label: section, children: sectionItems });
      }
      sectionItems!.push(node);
    } else {
      items.push(node);
    }
  };
  navigation.forEach(add);
  return items;
}

function TokenizedMenu(props: MenuProps) {
  const { token } = theme.useToken();
  return <Menu {...props} style={{
    background: 'transparent', borderInlineEnd: 0, color: token.colorTextSecondary,
    '--sidebar-child-font-size': `${(token.fontSize + token.fontSizeSM) / 2}px`,
    '--sidebar-selected-marker': 'var(--accent)',
    '--sidebar-selected-bg': `color-mix(in srgb, ${token.colorPrimary} 10%, ${token.colorBgContainer})`,
  } as CSSProperties} />;
}

function SidebarMenuContent({ module, basePath = '/admin' }: Props) {
  // Match the static HTML on the first client render. The current route owns
  // the initial expanded group; subsequent toggles belong to Ant Menu.
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useClientLayoutEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)');
    const sync = () => setCollapsed(desktop.matches && document.documentElement.dataset.sidebar === 'collapsed');
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-sidebar'] });
    desktop.addEventListener('change', sync);
    sync();
    return () => { observer.disconnect(); desktop.removeEventListener('change', sync); };
  }, []);
  useClientLayoutEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(preference.matches);
    sync();
    preference.addEventListener('change', sync);
    return () => preference.removeEventListener('change', sync);
  }, []);
  useClientLayoutEffect(() => {
    const sidebar = document.getElementById('sidebar');
    try {
      const saved = JSON.parse(sessionStorage.getItem(preferenceKey) || 'null');
      if (sidebar && Number.isFinite(saved?.scrollTop)) sidebar.scrollTop = saved.scrollTop;
    } catch { /* Storage is optional. */ }
  }, []);
  const items = useMemo(() => buildItems(module.href, basePath), [module.href, basePath]);
  const activeParent = navigation.find(item => item.children?.some(child => child.href === module.href));
  const activeParentKey = activeParent ? groupKey(activeParent) : '';

  const saveOpenKeys = (keys: string[]) => {
    setOpenKeys(keys);
    try {
      const groups = Object.fromEntries(navigation.filter(item => item.children).map(item => [groupKey(item), keys.includes(groupKey(item))]));
      sessionStorage.setItem(preferenceKey, JSON.stringify({ groups, scrollTop: document.getElementById('sidebar')?.scrollTop || 0 }));
    } catch { /* Storage is optional. */ }
  };

  const activeBackground = 'color-mix(in srgb, var(--accent) 13%, var(--ink))';
  const sidebarTheme = {
    components: {
      Menu: {
        itemBg: 'transparent', subMenuItemBg: 'transparent', itemColor: 'var(--muted)',
        itemHoverBg: 'color-mix(in srgb, var(--paper) 10%, var(--ink))', itemHoverColor: 'var(--text)',
        itemSelectedBg: activeBackground, itemSelectedColor: 'var(--text)',
        subMenuItemSelectedColor: 'var(--accent)',
        groupTitleColor: 'var(--muted)', itemHeight: 44, itemBorderRadius: 12,
        iconSize: 18, collapsedIconSize: 20,
      },
    },
    token: {
      // Keep brief structural feedback even when decorative motion is reduced.
      motion: true,
      motionDurationSlow: reducedMotion ? '0.18s' : '0.34s',
      motionDurationMid: reducedMotion ? '0.18s' : '0.34s',
      colorPrimary: 'var(--accent)', colorText: 'var(--text)', colorTextSecondary: 'var(--muted)',
      colorBgContainer: 'transparent', colorBgElevated: 'var(--surface)', fontFamily: 'inherit', fontSize: 14,
    },
  };
  return <nav aria-label="Nawigacja główna" data-sidebar-ant-nav>
    <ConfigProvider theme={sidebarTheme}>
      <TokenizedMenu
        className="sidebar-ant-menu"
        mode="inline"
        inlineIndent={28}
        items={items}
        selectedKeys={[module.href]}
        openKeys={collapsed ? [] : hasInteracted ? openKeys : activeParentKey ? [activeParentKey] : openKeys}
        onOpenChange={keys => {
          if (collapsed) document.getElementById('sidebar-collapse')?.click();
          setHasInteracted(true);
          saveOpenKeys(keys.map(String).slice(-1));
        }}
      />
    </ConfigProvider>
  </nav>;
}

export default function SidebarNav(props: Props) {
  return <SidebarMenuContent {...props} />;
}
