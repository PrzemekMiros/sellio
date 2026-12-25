import { messageLayout } from './ui/allegro-messages-layout';
import { Badge, Button, ConfigProvider, Flex, Tabs, Tag, Tooltip, Typography } from 'antd';
import MailInbox from './MailInbox';
import { MailOutlined, LoadingOutlined, PlusOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { useEffect, useRef, useState } from 'react';
import AdminAntProvider from './ui/AdminAntProvider';
import EbayMessages from './EbayMessages';
import AllegroMessages, { type MessageActions } from './AllegroMessages';

type Marketplace = 'allegro' | 'ebay' | 'email';
const asChannel = (key: string | null): Marketplace => key === 'email' || key === 'ebay' ? key : 'allegro';
type Props = { initialPreview?: boolean; initialMarketplace?: Marketplace; basePath?: string };

function Content({ initialPreview = false, initialMarketplace = 'allegro', basePath = '/admin/wiadomosci' }: Props) {
  const [activeMarketplace, setActiveMarketplace] = useState<Marketplace>(initialMarketplace);
  useEffect(() => {
    const breadcrumb = document.querySelector('[data-message-breadcrumb]');
    if (breadcrumb) breadcrumb.textContent = activeMarketplace === 'email' ? 'Wiadomości E-mail' : activeMarketplace === 'ebay' ? 'Wiadomości Ebay' : 'Wiadomości Allegro';
  }, [activeMarketplace]);
  const allegroActions = useRef<MessageActions>(null);
  const ebayActions = useRef<MessageActions>(null);
  const [allegroBusy, setAllegroBusy] = useState(true);
  const [ebayBusy, setEbayBusy] = useState(true);
  const [allegroReplyCount, setAllegroReplyCount] = useState<number | null>(null);
  const [allegroBackgroundCount, setAllegroBackgroundCount] = useState<number | null>(null);
  const [ebayReplyCount, setEbayReplyCount] = useState<number | null>(null);
  const [mailPending, setMailPending] = useState<number | null>(null);
  const [navigationHost, setNavigationHost] = useState<HTMLDivElement | null>(null);
  const mailGreen = '#237a40';
  const [accent, accentHover, accentActive] = {
    allegro: ['#e34910', '#c73d0b', '#a83209'],
    ebay: ['#3668d8', '#2854b8', '#204493'],
    email: [mailGreen, '#1c6b36', '#15552a'],
  }[activeMarketplace];
  const link = activeMarketplace === 'ebay' ? 'var(--ebay-message-link)' : activeMarketplace === 'email' ? 'color-mix(in srgb, var(--success) 70%, var(--text))' : accent;
  const linkHover = activeMarketplace === 'ebay' ? 'var(--ebay-message-link-hover)' : accentHover;
  const linkActive = activeMarketplace === 'ebay' ? 'var(--ebay-message-link-active)' : accentActive;
  const channelTokens = {
    colorPrimary: accent, colorPrimaryHover: accentHover, colorPrimaryActive: accentActive,
    colorPrimaryBorder: link, colorPrimaryBorderHover: linkHover,
    colorPrimaryBg: `color-mix(in srgb, ${accent} 10%, var(--surface))`,
    colorPrimaryBgHover: `color-mix(in srgb, ${accent} 16%, var(--surface))`,
    colorPrimaryText: link, colorPrimaryTextHover: linkHover, colorPrimaryTextActive: linkActive,
    colorLink: link, colorLinkHover: linkHover, colorLinkActive: linkActive,
  };
  const storageKey = `sellnexo-message-channel:${basePath}`;
  const remember = (channel: Marketplace) => {
    try { sessionStorage.setItem(storageKey, channel); } catch { /* Storage can be disabled. */ }
  };
  useEffect(() => {
    const syncLocation = () => {
      const pathChannel = window.location.pathname.replace(/\/$/, '').slice(basePath.length + 1);
      let channel: Marketplace = asChannel(pathChannel);
      if (!pathChannel) {
        try { channel = asChannel(sessionStorage.getItem(storageKey)); } catch { /* Use Allegro by default. */ }
        window.history.replaceState(window.history.state, '', `${basePath}/${channel}${window.location.search}${window.location.hash}`);
      }
      setActiveMarketplace(channel);
      remember(channel);
    };
    syncLocation();
    window.addEventListener('popstate', syncLocation);
    return () => window.removeEventListener('popstate', syncLocation);
  }, [basePath, storageKey]);
  const changeMarketplace = (key: string) => {
    const channel: Marketplace = asChannel(key);
    setActiveMarketplace(channel);
    remember(channel);
    window.history.pushState(window.history.state, '', `${basePath}/${channel}${window.location.search}${window.location.hash}`);
  };
  const settings = basePath.replace(/wiadomosci$/, 'email-responder#skrzynka');
  const marketplaceTab = (name: string, logo: string | null, className: string, count: number | null, hint?: string) => {
    const logoClass = `marketplace-tab-logo max-[500px]:!hidden ${messageLayout['marketplace-tab-logo']} ${className}`;
    return <span className={`marketplace-tab-label ${messageLayout['marketplace-tab-label']} inline-flex items-center gap-2 min-h-8 p-[4px_8px] max-[500px]:gap-1 max-[500px]:px-1`}>
      {logo ? <img className={logoClass} src={logo} alt="" aria-hidden="true" /> :
        <span className={`${logoClass} !grid place-items-center text-[color:color-mix(in_srgb,var(--success)_80%,var(--ink))]`} aria-hidden="true"><MailOutlined className="!m-0 !text-[16px]" /></span>}
      <span className={`marketplace-tab-name ${messageLayout['marketplace-tab-name']}`}>{name}</span>
      <Tooltip title={hint ?? (count === null ? 'Licznik dostępny po ustaleniu statusu odpowiedzi rozmów tego kanału.' : 'Wszystkie rozmowy wymagające odpowiedzi w tym kanale.')}>
        <Badge color={logo ? undefined : mailGreen} showZero count={count ?? '—'} overflowCount={Number.MAX_SAFE_INTEGER} title="" />
      </Tooltip>
    </span>;
  };
  return <ConfigProvider theme={{ token: channelTokens, components: { Button: { colorLink: link, colorLinkHover: linkHover, colorLinkActive: linkActive }, Tabs: { horizontalItemPadding: '0', horizontalItemPaddingLG: '0', horizontalItemGutter: 12 }, Avatar: { colorTextPlaceholder: 'color-mix(in srgb,var(--text) 6%,var(--surface))', colorTextLightSolid: 'var(--text)', textFontSize: 12 }, Select: { activeBorderColor: accent, hoverBorderColor: accentHover, activeOutlineColor: `color-mix(in srgb, ${accent} 15%, transparent)` }, Segmented: { trackBg: 'color-mix(in srgb, var(--text) 3%, var(--surface))', itemColor: 'var(--text)', itemHoverColor: 'var(--text)', itemSelectedBg: 'color-mix(in srgb, var(--accent) 12%, var(--surface))', itemSelectedColor: 'var(--text)', itemHoverBg: 'color-mix(in srgb, var(--text) 6%, var(--surface))' } } }}><section className={`messages-center ${messageLayout["messages-center"]} mt-[-16px] [@media(max-width:700px)]:mt-[-8px]`} data-marketplace={activeMarketplace} data-marketplace-messages aria-label="Wiadomości od klientów" style={{ minWidth: 0 }}>
    <Tabs activeKey={activeMarketplace} onChange={changeMarketplace} size="large" renderTabBar={(props, DefaultTabBar) => <div className={`am-channel-toolbar ${messageLayout["am-channel-toolbar"]} flex flex-wrap items-center gap-3 mb-3 p-[8px_12px] [@media(max-width:700px)]:flex-wrap [@media(max-width:700px)]:gap-2`}><DefaultTabBar {...props} className="!m-0 !min-w-0 !flex-none max-[700px]:!basis-full before:!border-0 [&_.ant-tabs-ink-bar]:!hidden" />
      {allegroBackgroundCount !== null && <Tooltip title={`Pobrano ${allegroBackgroundCount} rozmów. Pozostałe pobierają się w tle — możesz już odpowiadać.`}>
        <span role="status" className="inline-flex min-w-0 items-center gap-2 text-xs text-[var(--muted)]" aria-label={`Allegro: pobrano ${allegroBackgroundCount} rozmów. Pobieranie pozostałych w tle.`}>
          <LoadingOutlined spin aria-hidden="true" />
          <span>Allegro: pobrano {allegroBackgroundCount} · pobieranie w tle</span>
        </span>
      </Tooltip>}
      {initialPreview && <div className={`am-demo-note ${messageLayout["am-demo-note"]} flex flex-1 min-w-0 items-center gap-2 min-h-6 [@media(max-width:700px)]:items-start`}><Tag bordered={false}>Demo</Tag><Typography.Text type="secondary">Przykładowe rozmowy. Odpowiedzi nie są wysyłane do klientów.</Typography.Text></div>}
      <ConfigProvider theme={{ components: { Button: {
        defaultBg: 'var(--surface)',
        defaultHoverBg: 'color-mix(in srgb,var(--text) 5%,var(--surface))',
        defaultActiveBg: 'color-mix(in srgb,var(--text) 8%,var(--surface))',
        colorBgContainerDisabled: 'color-mix(in srgb,var(--text) 4%,var(--surface))',
        defaultShadow: 'none',
      } } }}><Flex className={`am-channel-actions ${messageLayout["am-channel-actions"]} shrink-0 !ml-auto [@media(max-width:700px)]:w-full`} gap={8} align="center" justify="flex-end" wrap>
      {activeMarketplace === 'email' ? <div ref={setNavigationHost} className="flex flex-wrap items-center gap-2" /> : <><Button className="am-select-conversation" size="middle" color="primary" variant="filled" icon={<UnorderedListOutlined aria-hidden="true" />} onClick={() => (activeMarketplace === 'ebay' ? ebayActions : allegroActions).current?.openList()}>Wybierz rozmowę</Button>
      <div className={`am-channel-navigation ${messageLayout["am-channel-navigation"]}`} ref={setNavigationHost} />
      <Button size="middle" icon={<PlusOutlined aria-hidden="true" />} aria-label="Nowa wiadomość" disabled={activeMarketplace === 'ebay' ? ebayBusy : allegroBusy} onClick={() => (activeMarketplace === 'ebay' ? ebayActions : allegroActions).current?.openCompose()}>Nowa</Button></>}
    </Flex></ConfigProvider></div>} items={[
      { key: 'allegro', forceRender: true, label: marketplaceTab('Allegro', '/brands/allegro.ico', 'marketplace-tab-logo-allegro', allegroReplyCount), children: <AllegroMessages active={activeMarketplace === 'allegro'} initialPreview={initialPreview} actionsRef={allegroActions} onBusyChange={setAllegroBusy} onReplyCountChange={setAllegroReplyCount} onBackgroundCountChange={setAllegroBackgroundCount} toolbarTarget={activeMarketplace === 'allegro' ? navigationHost : null} /> },
      { key: 'ebay', forceRender: true, label: marketplaceTab('eBay', '/brands/ebay-logo.svg', 'marketplace-tab-logo-ebay', ebayReplyCount), children: initialPreview ? <AllegroMessages active={activeMarketplace === 'ebay'} marketplace="ebay" initialPreview actionsRef={ebayActions} onBusyChange={setEbayBusy} onReplyCountChange={setEbayReplyCount} toolbarTarget={activeMarketplace === 'ebay' ? navigationHost : null} /> : <EbayMessages active={activeMarketplace === 'ebay'} onBusyChange={setEbayBusy} onReplyCountChange={setEbayReplyCount} actionsRef={ebayActions} toolbarTarget={activeMarketplace === 'ebay' ? navigationHost : null} /> },
      { key: 'email', label: marketplaceTab('E-mail', null, 'marketplace-tab-logo-email', mailPending,
          mailPending === null ? 'Otwórz podłączoną skrzynkę, aby pobrać licznik.' : 'Wymagające odpowiedzi wśród 30 najnowszych wiadomości w Odebranych.'),
        children: <MailInbox onPendingChange={setMailPending} toolbar={activeMarketplace === 'email' ? navigationHost : null} settings={settings} preview={initialPreview} /> },
    ]} />
  </section></ConfigProvider>;
}
export default function MarketplaceMessagesApp(props: Props) { return <AdminAntProvider><Content {...props} /></AdminAntProvider>; }
