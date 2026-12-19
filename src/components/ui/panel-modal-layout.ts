/** Shared portal geometry within the admin content, including a collapsed sidebar. */
export const panelModalWrapper = '!fixed !inset-0 !left-[var(--sidebar-width)] !w-auto !h-screen !p-6 box-border flex !items-center !justify-center !overflow-auto before:!hidden max-[900px]:!left-0';
export const panelModalDialog = '!top-0 !m-0 max-h-[calc(100vh-48px)]';
export const panelModalSlots = {
  content: 'flex flex-col max-h-[calc(100dvh-48px)] overflow-hidden',
  header: 'shrink-0', footer: 'shrink-0', body: 'min-h-0 overflow-y-auto',
};
