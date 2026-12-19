/** Tailwind slots shared by static markup and runtime-created elements.
 * Semantic class names remain available to controllers and tests. */
export const mailboxLayout = {
  "mailbox-page": [
    "text-[var(--text)]",
    "[&_[hidden]]:hidden!",
    "[&_.integration-feedback:empty]:hidden",
    "[&_:is(button,_input,_textarea):focus-visible:not(:where(.ant-input,_.ant-input-number-input,_.ant-select-selection-search-input,_.ant-picker-input_>_input,_.ant-mentions_>_textarea,_.ant-checkbox-input,_.ant-radio-input,_.ant-radio-button-input))]:[outline:2px_solid_var(--accent)] [&_:is(button,_input,_textarea):focus-visible:not(:where(.ant-input,_.ant-input-number-input,_.ant-select-selection-search-input,_.ant-picker-input_>_input,_.ant-mentions_>_textarea,_.ant-checkbox-input,_.ant-radio-input,_.ant-radio-button-input))]:outline-offset-[3px]",
    "[@media(max-width:1000px)]:[&.is-reading_.mailbox-inbox]:hidden",
    "[@media(max-width:1000px)]:[&.is-reading_.mailbox-reader]:block",
    "[@media(max-width:600px)]:[&.is-reading_.mailbox-sidebar]:hidden",
  ].join(' '),
  "mailbox-message": [
    "flex grid-cols-[1fr_auto] gap-[10px] p-[16px_10px] [border:1px_solid_transparent] rounded-[var(--radius-control)] bg-transparent items-center shrink-0 w-full text-left text-[var(--text)] [font-family:inherit] cursor-pointer",
    "[&_small]:text-[var(--muted)] [&_small]:text-[.75rem]",
    "[&_time]:text-[var(--muted)] [&_time]:text-[.6rem] [&_time]:self-start [&_time]:pt-1 [&_time]:whitespace-nowrap",
    "[&_p]:col-[1/-1] [&_p]:m-[4px_0_0] [&_p]:font-[650]",
    "[&[data-unread=true]]:[border-left:3px_solid_var(--accent)]",
    "[&:hover]:bg-[var(--list-hover)]",
    "[&[aria-pressed=true]]:bg-[var(--surface)] [&[aria-pressed=true]]:border-[var(--border)] [&[aria-pressed=true]]:shadow-[0_2px_6px_color-mix(in_srgb,var(--text)_5%,transparent)]",
  ].join(' '),
  "mailbox-dialog": [
    "[border:1px_solid_var(--border)] rounded-[var(--radius-dialog)] text-[var(--text)] bg-[var(--surface)] [scrollbar-width:thin] [scrollbar-color:var(--muted)_transparent]",
    "[&::backdrop]:bg-[color-mix(in_srgb,var(--black)_55%,transparent)]",
    "[&_header]:flex [&_header]:items-center [&_header]:justify-between [&_header]:gap-4 [&_header]:p-[20px_24px] [&_header]:[border-bottom:1px_solid_var(--border)]",
    "[&_footer]:flex [&_footer]:items-center [&_footer]:justify-end [&_footer]:gap-4 [&_footer]:p-[20px_24px] [&_footer]:[border-bottom:0] [&_footer]:[border-top:1px_solid_var(--border)]",
    "[&_header_h2]:m-0",
    "[&_header_p]:m-0 [&_header_p]:mt-[5px] [&_header_p]:text-[var(--muted)] [&_header_p]:text-[.8rem]",
    "[&_.icon-button]:border-0 [&_.icon-button]:bg-transparent [&_.icon-button]:text-[24px]",
    "[&_[data-mailbox-dialog-feedback]:empty]:hidden",
    "[@media(max-width:640px)]:[&_header]:p-[16px_18px]",
    "[@media(max-width:640px)]:[&_footer]:p-[16px_18px]",
    "[&_[data-mailbox-dialog-feedback]]:m-[16px_24px] [&_[data-mailbox-dialog-feedback]]:[overflow-wrap:anywhere]",
  ].join(' '),
  "mailbox-form-grid": [
    "[&_label]:grid [&_label]:gap-[6px] [&_label]:text-[.8rem] [&_label]:font-[650]",
    "[&_input]:min-h-10 [&_input]:p-[8px_10px] [&_input]:[border:1px_solid_var(--border)] [&_input]:rounded-[var(--radius-control)] [&_input]:text-[inherit] [&_input]:bg-[var(--surface)] [&_input]:[font-family:inherit]",
    "[&_select]:min-h-10 [&_select]:p-[8px_10px] [&_select]:[border:1px_solid_var(--border)] [&_select]:rounded-[var(--radius-control)] [&_select]:text-[inherit] [&_select]:bg-[var(--surface)] [&_select]:[font-family:inherit]",
  ].join(' '),
  "mailbox-security-note": [
    "text-[var(--muted)] bg-[var(--list-header)] rounded-[var(--radius-control)] text-[.8rem]",
  ].join(' '),
  "mailbox-sidebar": [
    "[scrollbar-width:thin] [scrollbar-color:var(--muted)_transparent] [border-right:1px_solid_var(--border)]",
    "[&_h2]:m-[8px_10px_-12px] [&_h2]:text-[.65rem] [&_h2]:tracking-[.12em] [&_h2]:uppercase [&_h2]:text-[var(--muted)]",
    "[@media(max-width:600px)]:[border-right:0] [@media(max-width:600px)]:[border-bottom:1px_solid_var(--border)]",
    "[@media(max-width:600px)]:[&_h2]:hidden",
  ].join(' '),
  "mailbox-folders": [
    "[scrollbar-width:thin] [scrollbar-color:var(--muted)_transparent]",
    "[&_button]:flex [&_button]:items-center [&_button]:gap-[10px] [&_button]:min-h-10 [&_button]:p-[10px_12px] [&_button]:border-0 [&_button]:rounded-[var(--radius-control)] [&_button]:[font-family:inherit] [&_button]:!text-[.8rem] [&_button]:text-[var(--muted)] [&_button]:bg-transparent [&_button]:text-left [&_button]:cursor-pointer [&_button]:[overflow-wrap:anywhere]",
    "[&_[aria-current=page]]:bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] [&_[aria-current=page]]:!text-[var(--accent)] [&_[aria-current=page]]:!font-[650]",
    "[@media(max-width:600px)]:[&_button]:shrink-0",
  ].join(' '),
  "mailbox-list": [
    "[scrollbar-width:thin] [scrollbar-color:var(--muted)_transparent]",
  ].join(' '),
  "mailbox-reader": [
    "[scrollbar-width:thin] [scrollbar-color:var(--muted)_transparent]",
    "[@media(max-width:1000px)]:hidden",
  ].join(' '),
  "mailbox-loading": [
    "bg-[var(--border)]",
    "[&::after]:[content:''] [&::after]:absolute [&::after]:inset-0 [&::after]:w-[32%] [&::after]:bg-[var(--accent)] [&::after]:[animation:mailbox-progress_1.6s_ease-in-out_infinite]",
    "[&_label]:block [&_label]:w-full [&_label]:h-full [&_label]:text-[0]",
    "[&_progress]:absolute [&_progress]:w-[1px] [&_progress]:h-[1px] [&_progress]:[opacity:0] [&_progress]:[accent-color:var(--accent)]",
    "[@media(prefers-reduced-motion:reduce)]:[&::after]:w-full [@media(prefers-reduced-motion:reduce)]:[&::after]:[animation:none]",
  ].join(' '),
  "mailbox-workspace": [
    "[border:1px_solid_var(--border)] rounded-[var(--radius-card)] bg-[var(--surface)]",
  ].join(' '),
  "mailbox-account": [
    "[&_>_div]:min-w-0",
    "[&_strong]:block [&_strong]:[overflow-wrap:anywhere] [&_strong]:text-[.75rem]",
    "[&_small]:block [&_small]:[overflow-wrap:anywhere] [&_small]:text-[.75rem] [&_small]:text-[var(--muted)] [&_small]:mt-[5px]",
  ].join(' '),
  "mailbox-avatar": [
    "rounded-full text-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] text-[.7rem] font-bold",
  ].join(' '),
  "mailbox-sidebar-note": [
    "text-[var(--muted)] text-[.7rem] leading-[1.6]",
    "[&_svg]:shrink-0",
    "[&_p]:m-0",
    "[@media(max-width:600px)]:hidden",
  ].join(' '),
  "mailbox-inbox": [
    "[border-right:1px_solid_var(--border)] bg-[var(--list-header)]",
    "[@media(max-width:600px)]:border-0",
  ].join(' '),
  "mailbox-list-header": [
    "[border-bottom:1px_solid_var(--border)]",
    "[&_>_div]:flex [&_>_div]:items-center [&_>_div]:justify-between",
    "[&_h2]:!m-0 [&_h2]:text-[.95rem]",
    "[&_[data-message-count]]:text-[.75rem] [&_[data-message-count]]:text-[var(--muted)]",
  ].join(' '),
  "mailbox-search": [
    "[&_input]:w-full [&_input]:min-w-0 [&_input]:h-10 [&_input]:p-[0_12px] [&_input]:[border:1px_solid_var(--border)] [&_input]:rounded-[var(--radius-control)] [&_input]:text-[var(--text)] [&_input]:bg-[var(--surface)] [&_input]:[font-family:inherit] [&_input]:!text-[.8rem] [&_input]:box-border",
  ].join(' '),
  "mailbox-filter": [
    "text-[.72rem] text-[var(--muted)]",
    "[&_input]:[accent-color:var(--accent)]",
  ].join(' '),
  "mailbox-message-text": [
    "flex-1 min-w-0 grid gap-[6px]",
    "[&_strong]:overflow-hidden [&_strong]:text-ellipsis [&_strong]:whitespace-nowrap [&_strong]:text-[.75rem]",
    "[&_>_span]:overflow-hidden [&_>_span]:text-ellipsis [&_>_span]:whitespace-nowrap [&_>_span]:text-[.72rem] [&_>_span]:text-[var(--muted)]",
  ].join(' '),
  "mailbox-list-empty": [
    "text-center text-[.8rem] text-[var(--muted)] leading-[1.7]",
  ].join(' '),
  "mailbox-list-footer": [
    "[border-top:1px_solid_var(--border)] text-[.65rem] text-[var(--muted)] text-center",
  ].join(' '),
  "mailbox-reader-empty": [
    "box-border text-center",
    "[&_>_span]:text-[var(--accent)] [&_>_span]:bg-[color-mix(in_srgb,var(--accent)_8%,var(--surface))] [&_>_span]:p-[22px] [&_>_span]:rounded-full",
    "[&_h2]:text-[1.15rem] [&_h2]:m-[24px_0_8px]",
    "[&_p]:max-w-70 [&_p]:text-[var(--muted)] [&_p]:text-[.85rem] [&_p]:leading-[1.7]",
  ].join(' '),
  "mailbox-reader-toolbar": [
    "[border-bottom:1px_solid_var(--border)] text-[.7rem] text-[var(--muted)]",
  ].join(' '),
  "mailbox-letter": [
    "[&_h2]:m-[0_0_24px] [&_h2]:text-[1.35rem] [&_h2]:leading-[1.4] [&_h2]:[overflow-wrap:anywhere]",
    "[&_ul]:pl-5 [&_ul]:text-[.8rem] [&_ul]:text-[var(--muted)] [&_ul]:[overflow-wrap:anywhere]",
  ].join(' '),
  "mailbox-sender": [
    "[border-bottom:1px_solid_var(--border)] text-[.75rem]",
    "[&_>_div]:min-w-0 [&_>_div]:flex-1 [&_>_div]:[overflow-wrap:anywhere]",
    "[&_small]:block [&_small]:mt-[5px] [&_small]:text-[var(--muted)]",
    "[&_time]:text-[var(--muted)] [&_time]:text-[.65rem]",
  ].join(' '),
  "mailbox-reply-field": [
    "text-[.8rem] font-[650]",
    "[&_textarea]:w-full [&_textarea]:min-h-45 [&_textarea]:box-border [&_textarea]:resize-y [&_textarea]:p-3 [&_textarea]:[border:1px_solid_var(--border)] [&_textarea]:rounded-[var(--radius-control)] [&_textarea]:text-[inherit] [&_textarea]:bg-[var(--surface)] [&_textarea]:[font-family:inherit] [&_textarea]:leading-[1.55]",
  ].join(' '),
  "mailbox-reply-dialog": [
    "[&_footer]:mt-0",
  ].join(' '),
};
