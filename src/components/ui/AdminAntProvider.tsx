import { useEffect, useState, type PropsWithChildren } from 'react';
import { ConfigProvider, theme } from 'antd';
import type { ThemeConfig } from 'antd';
import plPLModule from 'antd/locale/pl_PL';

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
      fontFamily: 'inherit', fontSize: 13, borderRadius: 6, controlHeight: 36, controlHeightSM: 28,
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
    components: {
      Table: { headerBg: 'var(--surface)', headerColor: 'var(--text)', borderColor: 'var(--border)' },
      Tag: { defaultBg: 'var(--surface)' },
    },
  });
  useEffect(() => {
    const sync = () => {
      const style = getComputedStyle(document.body);
      const value = (name: string) => style.getPropertyValue(name).trim();
      setConfig({
        algorithm: document.documentElement.dataset.theme === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          fontSize: 13, borderRadius: 6, controlHeight: 36, controlHeightSM: 28,
          colorPrimary: value('--accent'), colorLink: value('--accent'), fontFamily: 'inherit',
          colorBgContainer: value('--surface'), colorBgElevated: value('--surface'),
          colorText: value('--text'), colorTextHeading: value('--text'),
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
  const tokens = theme.getDesignToken(config);
  const activePageBg = `color-mix(in srgb, ${tokens.colorPrimary} ${config.algorithm === theme.darkAlgorithm ? 25 : 7}%, ${tokens.colorBgContainer})`;
  const sharedTheme: ThemeConfig = {
    ...config,
    components: { ...config.components, Pagination: { itemActiveBg: activePageBg } },
  };
  return <ConfigProvider locale={plPL} componentSize="small" theme={sharedTheme}>
    <style dangerouslySetInnerHTML={{ __html: `.admin-panel .products-warehouse-select.ant-select-outlined:has(.ant-select-selection-item) > .ant-select-selector {
        border-color: ${tokens.colorPrimary} !important;
      }
      .admin-panel .ant-pagination .ant-pagination-item-active > a,
      .admin-panel .ant-pagination .ant-pagination-item-active:hover > a { color: ${tokens.colorText}; }
      .admin-panel .offers-current-page, .admin-panel .ao-pagination .ao-current-tab,
      .admin-panel .products-result > .ao-pagination .ao-current-tab {
        background: ${activePageBg}; color: ${tokens.colorText}; border-color: ${tokens.colorPrimary};
      }
      .admin-panel .sellnexo-table-price {
        font-size: ${tokens.fontSize}px;
        line-height: ${tokens.lineHeight};
        font-variant-numeric: tabular-nums;
      }
      .admin-panel .offers-ant-panel .ant-table .offer-duration {
        font-size: ${tokens.fontSize}px;
      }
      .admin-panel .offers-ant-panel .ant-table .offer-duration small {
        font-size: ${tokens.fontSize - 2}px;
      }
      .admin-panel .ant-select-outlined:not(.ant-select-status-error):not(.ant-select-status-warning):has(.ant-select-selection-item) > .ant-select-selector {
        border-color: ${tokens.colorPrimary} !important;
      }
      .admin-panel .ant-select-outlined:not(.ant-select-disabled):not(.ant-select-status-error):not(.ant-select-status-warning):has(.ant-select-selection-item):hover > .ant-select-selector {
        border-color: ${tokens.colorPrimaryHover} !important;
      }
      .admin-panel [data-products-filters] .ant-select-outlined[data-filter-selected="false"]:not(.ant-select-focused):not(.ant-select-open):not(.ant-select-status-error):not(.ant-select-status-warning):not(:hover) > .ant-select-selector {
        border-color: ${tokens.colorBorder} !important;
      }
      .admin-panel .ant-checkbox-inner {
        background-color: ${tokens.colorBgContainer} !important;
        border-color: ${tokens.colorBorder} !important;
      }
      .admin-panel .ant-checkbox-checked .ant-checkbox-inner,
      .admin-panel .ant-checkbox-indeterminate .ant-checkbox-inner {
        background-color: ${tokens.colorPrimary} !important;
        border-color: ${tokens.colorPrimary} !important;
      }
      .admin-panel .ant-checkbox-checked .ant-checkbox-inner::after {
        border-color: ${tokens.colorTextLightSolid} !important;
      }
      .admin-panel .ant-checkbox-indeterminate .ant-checkbox-inner::after {
        background-color: ${tokens.colorTextLightSolid} !important;
      }` }} />
    {children}
  </ConfigProvider>;
}
