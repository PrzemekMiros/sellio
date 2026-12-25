import { useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { ConfigProvider, theme } from 'antd';
import type { ThemeConfig } from 'antd';
import plPLModule from 'antd/locale/pl_PL';
import { adminComponents, adminLayoutTokens } from './admin-theme';

// Ant's CommonJS locale is Node-compatible; normalize the Vite/CJS default wrapper.
const plPL = (plPLModule as unknown as { default?: typeof plPLModule }).default ?? plPLModule;

/** One theme/locale boundary for React modules in the Astro admin shell. */
export default function AdminAntProvider({ children }: PropsWithChildren) {
  const [config, setConfig] = useState<ThemeConfig>({
    // CSS variables cannot be parsed by Ant's palette generator. Apply semantic
    // colors after deriving the palette so SSR follows the theme before effects run.
    algorithm: seed => ({
      ...theme.defaultAlgorithm(seed),
      colorPrimary: 'var(--accent)',
      colorPrimaryHover: 'var(--accent)',
      colorPrimaryActive: 'var(--accent)',
      colorPrimaryBg: 'color-mix(in srgb, var(--accent) 12%, var(--surface))',
      colorPrimaryBorder: 'var(--accent)',
      colorLink: 'var(--accent)', colorLinkHover: 'var(--accent)', colorLinkActive: 'var(--accent)',
      ...Object.fromEntries(['Info', 'Success', 'Warning', 'Error'].flatMap(name => {
        const color = `var(--${name === 'Error' ? 'danger' : name.toLowerCase()})`;
        return [[`color${name}`, color], [`color${name}Text`, color],
          [`color${name}Bg`, `color-mix(in srgb, ${color} 12%, var(--surface))`],
          [`color${name}Border`, `color-mix(in srgb, ${color} 40%, var(--surface))`]];
      })),
    }),
    token: {
      ...adminLayoutTokens,
      colorPrimary: 'var(--accent)', colorLink: 'var(--accent)',
      colorBgContainer: 'var(--surface)', colorBgElevated: 'var(--surface)',
      colorText: 'var(--text)', colorTextHeading: 'var(--text)',
      colorTextSecondary: 'var(--muted)', colorTextTertiary: 'var(--muted)',
      colorTextQuaternary: 'var(--muted)', colorTextDescription: 'var(--muted)',
      colorFill: 'color-mix(in srgb, var(--text) 16%, var(--surface))',
      colorFillSecondary: 'color-mix(in srgb, var(--text) 10%, var(--surface))',
      colorFillTertiary: 'color-mix(in srgb, var(--text) 6%, var(--surface))',
      colorFillContent: 'color-mix(in srgb, var(--text) 6%, var(--surface))',
      colorFillContentHover: 'color-mix(in srgb, var(--text) 16%, var(--surface))',
      colorTextPlaceholder: 'var(--muted)', colorTextDisabled: 'var(--muted)',
      colorBorder: 'var(--border)', colorBorderSecondary: 'var(--border)',
      colorBgContainerDisabled: 'var(--surface)',
    },
  });
  useEffect(() => {
    const sync = () => {
      const style = getComputedStyle(document.body);
      const value = (name: string) => style.getPropertyValue(name).trim();
      setConfig({
        algorithm: document.documentElement.dataset.theme === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          ...adminLayoutTokens,
          colorPrimary: value('--accent'), colorLink: value('--accent'),
          colorBgContainer: value('--surface'), colorBgElevated: value('--surface'),
          colorText: value('--text'), colorTextHeading: value('--text'),
          colorTextSecondary: 'var(--muted)', colorTextTertiary: 'var(--muted)',
          colorTextQuaternary: 'var(--muted)', colorTextDescription: 'var(--muted)',
          colorTextPlaceholder: value('--muted'),
          colorTextDisabled: 'color-mix(in srgb, var(--muted) 70%, var(--surface))',
          colorBorder: value('--border'), colorBorderSecondary: value('--border'),
          colorBgContainerDisabled: value('--surface'),
        },
      });
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  const tokens = useMemo(() => theme.getDesignToken(config), [config]);
  const sharedTheme = useMemo<ThemeConfig>(() => ({
    ...config,
    components: { ...config.components, ...adminComponents },
  }), [config]);
  return <ConfigProvider locale={plPL} componentSize="middle" theme={sharedTheme}>
    <style dangerouslySetInnerHTML={{ __html: `.admin-panel {
        --admin-ant-font-size: ${tokens.fontSize}px;
        --admin-ant-font-size-small: ${tokens.fontSize - 2}px;
        --admin-ant-line-height: ${tokens.lineHeight};
      }` }} />
    {children}
  </ConfigProvider>;
}
