/** Shared by the Allegro table, its SSR fallback and the eBay offer demo. */
export const offerPanel = 'min-w-0 overflow-hidden border border-[var(--border)] rounded-[var(--list-radius)] bg-[var(--surface)]';
export const offerStatuses = 'border-b border-[var(--border)] [&>.ant-btn]:!h-9 [&>.ant-btn]:shrink-0 [&>.is-active]:!text-[var(--text)] [&>.is-active]:!bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] [&>.is-active]:!font-semibold';
export const offerTools = 'border-b border-[var(--border)] text-[13px]';
export const offerSearch = 'flex-[0_1_320px] min-w-[220px] !gap-[var(--space-2)] !p-0 !border-0 min-[1200px]:flex-[0_0_320px] max-[600px]:basis-full max-[600px]:min-w-0';
export const offerPagination = 'max-[600px]:w-full [&>.ant-btn]:inline-flex [&>.ant-btn]:items-center [&>.ant-btn]:justify-center [&>.ant-btn]:!w-[var(--control-height)] [&>.ant-btn]:!h-[var(--control-height)] [&>.ant-btn]:!bg-transparent [&>.ant-btn]:!border-[var(--border)]';
export const offerThumbnail = 'block w-[54px] h-11 object-contain border border-[var(--border)] rounded-md bg-[var(--paper)]';
export const offerTitle = '!text-[var(--text)] ![font-weight:var(--list-title-weight)] !block [overflow-wrap:anywhere] hover:!text-[var(--accent)]';
export const offerTable = '[&_.ant-table-cell]:min-w-0 max-[767px]:[&_.ant-table-cell]:!px-2 max-[767px]:[&_.ant-table]:!text-[13px] [&_small]:block [&_small]:mt-1 [&_small]:text-xs [&_small]:text-[var(--muted)] max-[767px]:[&_small]:text-[11px]';
export const offerCount = 'px-1.5 border border-current rounded text-[11px] opacity-100';
export const offerCountColors: Record<string, string> = {
  active: 'text-[var(--success)] bg-[color-mix(in_srgb,var(--success)_18%,var(--surface))]',
  ended: 'text-[var(--muted)] bg-[color-mix(in_srgb,var(--muted)_16%,var(--surface))]',
  activating: 'text-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_18%,var(--surface))]',
  inactive: 'text-[var(--purple)] bg-[color-mix(in_srgb,var(--purple)_18%,var(--surface))]',
  error: 'text-[var(--danger)] bg-[color-mix(in_srgb,var(--danger)_18%,var(--surface))]',
};
