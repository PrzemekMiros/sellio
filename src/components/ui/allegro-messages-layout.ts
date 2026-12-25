/** Tailwind slots shared by static markup and runtime-created elements.
 * Semantic class names remain available to controllers and tests. */
export const messageLayout = {
  "messages-center": [
    "[&_.ant-tabs-tab[data-node-key=allegro]]:[--channel-color:var(--accent)] [&_.ant-tabs-tab[data-node-key=email]]:[--channel-color:var(--success)]",
    "[&_.ant-tabs-tab[data-node-key=ebay]]:[--channel-color:var(--ebay-message-link)]",
    "[&_.am-channel-toolbar_>_.ant-tabs-nav_.ant-tabs-tab-active[data-node-key]_.marketplace-tab-label]:bg-[color-mix(in_srgb,var(--channel-color)_12%,var(--surface))] [&_.am-channel-toolbar_>_.ant-tabs-nav_.ant-tabs-tab-active[data-node-key]_.marketplace-tab-label]:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--channel-color)_35%,transparent)]",
    "[&_.am-channel-toolbar_>_.ant-tabs-nav_.ant-tabs-tab-active_.marketplace-tab-label]:text-[var(--text)] [&_.am-channel-toolbar_>_.ant-tabs-nav_.ant-tabs-tab-active_.marketplace-tab-label]:bg-[color-mix(in_srgb,var(--text)_5%,transparent)]",
    "[&_.am-channel-toolbar_>_.ant-tabs-nav_.ant-tabs-tab:hover_.marketplace-tab-label]:text-[var(--text)] [&_.am-channel-toolbar_>_.ant-tabs-nav_.ant-tabs-tab:hover_.marketplace-tab-label]:bg-[color-mix(in_srgb,var(--text)_5%,transparent)]",
    "[&_.am-channel-toolbar_>_.ant-tabs-nav_.ant-tabs-tab-btn]:[text-shadow:none]",
  ].join(' '),
  "am-message-languages": [
    "text-[var(--muted)]",
    "[&_.ant-btn]:!text-[11px]",
  ].join(' '),
  "am-language-badge": [
    "text-[11px] leading-[20px] text-[var(--text)] whitespace-nowrap",
    "[&_svg]:w-[21px] [&_svg]:h-[14px] [&_svg]:rounded-[2px] [&_svg]:shadow-[0_0_0_1px_var(--border)]",
  ].join(' '),
  "marketplace-tab-label": [
    "rounded-md text-[var(--muted)] [transition:background_.15s_ease,color_.15s_ease]",
  ].join(' '),
  "marketplace-tab-logo": [
    "block flex-none w-[30px] h-[30px] p-1 object-contain [border:1px_solid_color-mix(in_srgb,var(--ink)_12%,var(--paper))] rounded-md bg-[var(--paper)] box-border",
  ].join(' '),
  "marketplace-tab-name": [
    "text-[inherit] text-[14px] font-medium leading-[20px]",
  ].join(' '),
  "am-channel-toolbar": [
    "[border:1px_solid_var(--border)] rounded-[10px] bg-[var(--surface)]",
  ].join(' '),
  "am-channel-navigation": [
    "[&:empty]:hidden",
    "[&_>_.ant-flex]:!items-center",
  ].join(' '),
  "am-page": [
    "grid gap-3 min-w-0",
  ].join(' '),
  "am-demo-note": [
    "!flex-[1_1_240px]",
    "text-[12px]",
    "[&_.ant-tag]:!m-0",
    "[&_.ant-typography]:!text-[12px]",
  ].join(' '),
  "am-workspace": [
    "[border:1px_solid_var(--border)] rounded-xl bg-[var(--surface)]",
    "[@media(max-width:700px)]:h-[max(600px,calc(100dvh_-_270px))]",
  ].join(' '),
  "am-demo": [
    "[&_.am-workspace]:h-[max(640px,calc(100dvh_-_246px))]",
    "[@media(max-width:700px)]:[&_.am-workspace]:h-[max(600px,calc(100dvh_-_300px))]",
  ].join(' '),
  "am-conversations-drawer": [
    "[&_.ant-drawer-body]:!flex [&_.ant-drawer-body]:!flex-col [&_.ant-drawer-body]:min-h-0 [&_.ant-drawer-body]:!p-0 [&_.ant-drawer-body]:!overflow-hidden",
    "[&_.ant-drawer-header]:!border-border [&_.ant-drawer-footer]:!border-border [&_.ant-drawer-footer]:!p-0",
  ].join(' '),
  "am-filters": [
    "[border-bottom:1px_solid_var(--border)]",
    "[&_.ant-typography]:!text-[12px]",
    "[&_.ant-segmented]:!p-1 [&_.ant-segmented]:!border [&_.ant-segmented]:!border-solid [&_.ant-segmented]:!border-border",
    "[&_.ant-segmented-group]:gap-1",
    "[&_.ant-segmented-item-selected]:!font-semibold [&_.ant-segmented-item-selected]:!shadow-sm",
    "[&_.ant-segmented-item-label]:!text-inherit [&_.ant-segmented-item-selected]:!text-[var(--text)]",
    "[&_.ant-segmented-item:has(input:checked)]:!text-[var(--text)] [&_.ant-segmented-item:has(input:checked)_.ant-segmented-item-label]:!text-[var(--text)]",
    "[&_.ant-segmented-item:has(input:focus-visible)]:outline-2 [&_.ant-segmented-item:has(input:focus-visible)]:outline-offset-2 [&_.ant-segmented-item:has(input:focus-visible)]:outline-[var(--accent)]",
  ].join(' '),
  "am-compose-modal": [
    "[&_.ant-modal-content]:!p-0 [&_.ant-modal-header]:!m-0 [&_.ant-modal-header]:!px-6 [&_.ant-modal-header]:!pt-6 [&_.ant-modal-header]:!pb-0 [&_.ant-modal-title]:!pr-6",
    "[&_.ant-modal-body]:!px-6 [&_.ant-modal-body]:!pt-0 [&_.ant-modal-body]:!pb-6",
    "max-[480px]:[&_.ant-modal-header]:!px-4 max-[480px]:[&_.ant-modal-body]:!px-4",
  ].join(' '),
  "am-avatar": [
    "shrink-0 font-medium",
  ].join(' '),
  "am-thread": [
    "[border:1px_solid_var(--border)] rounded-lg bg-[var(--surface)] text-[var(--text)] [font:inherit] text-left cursor-pointer",
    "[&:hover]:bg-[color-mix(in_srgb,var(--text)_6%,var(--surface))]",
    "[&[aria-pressed=true]]:border-[var(--accent)] [&[aria-pressed=true]]:bg-[color-mix(in_srgb,var(--accent)_8%,var(--surface))]",
    "[&[aria-pressed=true]::before]:[content:''] [&[aria-pressed=true]::before]:absolute [&[aria-pressed=true]::before]:left-0 [&[aria-pressed=true]::before]:top-5 [&[aria-pressed=true]::before]:bottom-5 [&[aria-pressed=true]::before]:w-[2px] [&[aria-pressed=true]::before]:rounded-[2px] [&[aria-pressed=true]::before]:bg-[var(--accent)]",
    "[&:focus-visible]:[outline:2px_solid_var(--accent)] [&:focus-visible]:outline-offset-[-2px]",
    "[&:disabled]:cursor-wait",
  ].join(' '),
  "am-thread-copy": [
    "[&_>_*]:overflow-hidden [&_>_*]:text-ellipsis [&_>_*]:whitespace-nowrap",
    "[&_strong]:[overflow-wrap:anywhere] [&_strong]:text-[13px] [&_strong]:font-semibold",
    "[&_>_span]:text-[12px] [&_>_span]:text-[var(--muted)]",
  ].join(' '),
  "am-loading": [
    "text-center",
  ].join(' '),
  "am-empty": [
    "text-center",
  ].join(' '),
  "am-pagination": [
    "[border-top:1px_solid_var(--border)]",
  ].join(' '),
  "am-reader-heading": [
    "[&_>_div]:min-w-0 [&_>_div]:[overflow-wrap:anywhere]",
  ].join(' '),
  "am-reader-name": [
    "[&.ant-typography]:!m-0 [&.ant-typography]:!text-[14px] [&.ant-typography]:!leading-[20px]",
  ].join(' '),
  "am-reply-status": [
    "!inline-flex !w-fit !max-w-full !shrink-0 !items-center !m-0 !rounded-md !px-2 !py-1 !text-[12px] !font-medium !leading-[16px]",
    "[&_.anticon]:text-[12px]",
  ].join(' '),
  "am-reader-subtitle": [
    "text-[12px] leading-[18px] text-[var(--muted)]",
    "[&_img]:w-5 [&_img]:h-[18px] [&_img]:p-[2px] [&_img]:object-contain [&_img]:rounded-[3px] [&_img]:bg-[#fff] [&_img]:box-border",
  ].join(' '),
  "am-history": [
    "[&_>_.am-reader-heading]:p-[4px_0_16px] [&_>_.am-reader-heading]:mb-auto",
    "[scrollbar-width:thin] [scrollbar-color:color-mix(in_srgb,var(--text)_20%,transparent)_transparent] [scrollbar-gutter:stable]",
    "[&_.am-pagination]:border-0 [&_.am-pagination]:p-0",
  ].join(' '),
  "am-thread-list": [
    "[scrollbar-width:thin] [scrollbar-color:color-mix(in_srgb,var(--text)_20%,transparent)_transparent] [scrollbar-gutter:stable]",
  ].join(' '),
  "am-day": [
    "text-[var(--muted)] text-[11px]",
    "[&::before]:[content:''] [&::before]:h-[1px] [&::before]:bg-[var(--border)] [&::before]:flex-1",
    "[&::after]:[content:''] [&::after]:h-[1px] [&::after]:bg-[var(--border)] [&::after]:flex-1",
  ].join(' '),
  "am-history-more": [
    "text-center",
  ].join(' '),
  "am-latest": [
    "[&_>_.ant-btn]:[transform:translateY(calc(-100%_-_8px))] [&_>_.ant-btn]:shadow-[0_2px_8px_color-mix(in_srgb,var(--text)_12%,transparent)]",
  ].join(' '),
  "am-message": [
    "shrink-0 max-w-[min(82%,640px)] [&:not(.am-message-own)]:self-start [overflow-wrap:anywhere]",
    "[&_p]:whitespace-pre-wrap [&_p]:leading-[1.7] [&_p]:m-0",
    "[&_.ant-tag]:mt-3 [&_.ant-tag]:!whitespace-normal",
    "[@media(max-width:1200px)]:max-w-[90%]",
    "[@media(max-width:700px)]:max-w-[95%]",
  ].join(' '),
  "am-message-own": [
    "self-end",
    "[&_.am-message-body]:bg-[color-mix(in_srgb,var(--text)_8%,var(--surface))] [&_.am-message-body]:border-[transparent] [&_.am-message-body]:rounded-[10px_2px_10px_10px]",
  ].join(' '),
  "am-message-meta": [
    "text-[11px] text-[var(--muted)]",
    "[&_>_span]:font-medium",
  ].join(' '),
  "am-message-body": [
    "[border:1px_solid_var(--border)] rounded-[2px_10px_10px] bg-[color-mix(in_srgb,var(--text)_3%,var(--surface))]",
  ].join(' '),
  "am-composer": [
    "[border-top:1px_solid_var(--border)] bg-[var(--surface)] box-border",
    "[@media(min-width:1100px)]:[border-top:0] [@media(min-width:1100px)]:[border-left:1px_solid_var(--border)]",
  ].join(' '),
  "am-reply-label": [
    "font-semibold text-[var(--text)]",
  ].join(' '),
  "am-composer-box": [
    "border-0 rounded-lg bg-[color-mix(in_srgb,var(--text)_5%,var(--surface))]",
    "[&:focus-within]:outline-none",
    "[&:focus-within_.am-reply-label]:text-[var(--accent)]",
    "[@media(min-width:1100px)]:box-border",
  ].join(' '),
  "am-composer-footer": [
    "[&_>_.ant-typography]:!text-[11px]",
    "[&_.ant-btn-primary]:[border-bottom:0] [&_.ant-btn-primary]:shadow-none",
    "[&_.ant-btn-primary:hover]:[border-bottom:0] [&_.ant-btn-primary:hover]:shadow-none",
    "[&_.ant-btn-primary:active]:[border-bottom:0] [&_.ant-btn-primary:active]:shadow-none",
    "bg-[color-mix(in_srgb,var(--text)_5%,var(--surface))]",
    "[&_>_.ant-flex]:!flex [&_>_.ant-flex]:!flex-wrap [&_>_.ant-flex]:!w-full [&_>_.ant-flex]:!min-w-0",
    "[&_>_.ant-flex_>_.ant-btn]:!h-10 [&_>_.ant-flex_>_.ant-btn]:!flex-auto [&_>_.ant-flex_>_.ant-btn]:!whitespace-nowrap [&_>_.ant-flex_>_.ant-btn]:!px-3 [&_>_.ant-flex_>_.ant-btn]:!text-[14px]",
    "[&_>_.ant-flex_>_.ant-btn-icon-only]:!flex-none [&_>_.ant-flex_>_.ant-btn-icon-only]:!w-10 [&_>_.ant-flex_>_.ant-btn-icon-only]:!p-0",
    "[&_>_.ant-flex_>_.ant-btn_>_span:last-child]:!whitespace-nowrap",
  ].join(' '),
  "am-language-controls": [
    "text-[12px]",
    "[&_.ant-select]:min-w-[210px] [&_.ant-select]:max-w-full",
    "[&_.ant-typography]:!text-[12px]",
    "[@media(max-width:700px)]:[&_.ant-select]:!w-full",
  ].join(' '),
  "am-reply-translation": [
    "[border-top:1px_solid_var(--border)]",
    "[&_.ant-typography]:!text-[12px]",
    "[&_>_.ant-btn]:!whitespace-normal [&_>_.ant-btn]:!h-auto [&_>_.ant-btn]:text-left [&_>_.ant-btn]:pl-0",
  ].join(' '),
  "am-translation-status": [
    "text-[11px] text-[var(--muted)]",
  ].join(' '),
  "am-translation-error": [
    "text-[11px]",
  ].join(' '),
  "am-channel-actions": [
    "[@media(max-width:700px)]:[&_>_.ant-btn:first-child]:flex-1",
  ].join(' '),
};
