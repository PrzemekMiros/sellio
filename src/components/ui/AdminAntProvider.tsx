import { useEffect, useState, type PropsWithChildren } from 'react';
import { ConfigProvider, theme } from 'antd';
import type { ThemeConfig } from 'antd';
import plPL from 'antd/es/locale/pl_PL';

/** One theme/locale boundary for React modules in the Astro admin shell. */
export default function AdminAntProvider({ children }: PropsWithChildren) {
  const [config, setConfig] = useState<ThemeConfig>({ token: { fontSize: 13, borderRadius: 6 } });
  useEffect(() => {
    const sync = () => {
      const style = getComputedStyle(document.body);
      const value = (name: string) => style.getPropertyValue(name).trim();
      setConfig({
        algorithm: document.documentElement.dataset.theme === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          fontSize: 13, borderRadius: 6, controlHeight: 36, controlHeightSM: 28,
          colorPrimary: value('--accent'), colorLink: value('--accent'), fontFamily: style.fontFamily,
          colorBgContainer: value('--surface'), colorBgElevated: value('--surface'),
          colorText: value('--text'), colorTextPlaceholder: value('--muted'),
          colorTextDisabled: 'color-mix(in srgb, var(--muted) 70%, var(--surface))',
        },
      });
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return <ConfigProvider locale={plPL} componentSize="small" theme={config}>{children}</ConfigProvider>;
}
