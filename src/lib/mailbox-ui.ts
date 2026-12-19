import { mailboxLayout } from '../components/ui/mailbox-layout';
import { authenticatedFetch } from './auth';

type Message = { id: string; from: string; subject: string; date: string | null; unread: boolean };
export function initMailbox() {
  const root = document.querySelector<HTMLElement>('[data-mailbox-page]');
  if (!root) return;
  const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-${key}]`)!;
  const form = get<HTMLFormElement>('mailbox-form'), dialog = get<HTMLDialogElement>('mailbox-dialog');
  const replyDialog = get<HTMLDialogElement>('mailbox-reply-dialog');
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const refresh = get<HTMLButtonElement>('mailbox-refresh');
  let loading = 0;
  function setLoading(active: boolean) {
    loading = Math.max(0, loading + (active ? 1 : -1));
    get('mailbox-loading').hidden = loading === 0;
    root!.setAttribute('aria-busy', String(loading > 0));
    if (refresh) refresh.disabled = loading > 0 || !configured;
  }
  let messages: Message[] = [], selected = '', folder = 'INBOX', configured = false, revision = 0;
  let presets: Record<string, { imapHost: string; smtpHost: string }> = {};
  const errorText = (error: unknown) => error instanceof Error ? error.message : 'Nie udało się połączyć ze skrzynką.';
  async function request(payload?: Record<string, unknown>) {
    const response = await authenticatedFetch('/v1/admin/mailbox', payload ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(45000),
    } : { signal: AbortSignal.timeout(45000) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || 'Serwer nie odpowiedział poprawnie. Spróbuj ponownie.');
    return data;
  }
  function resetReader() {
    revision++; selected = ''; root!.classList.remove('is-reading');
    get<HTMLButtonElement>('mailbox-reply').hidden = true;
    get('reader-empty').hidden = false; get('message-detail').hidden = true;
  }
  function render() {
    const query = get<HTMLInputElement>('mailbox-search').value.trim().toLocaleLowerCase('pl');
    const unread = get<HTMLInputElement>('unread-only').checked;
    const visible = messages.filter(message => (!unread || message.unread) && (message.from + ' ' + message.subject).toLocaleLowerCase('pl').includes(query));
    if (selected && !visible.some(message => message.id === selected)) resetReader();
    get('message-count').textContent = String(visible.length);
    get('mailbox-list').replaceChildren();
    get('mailbox-empty').hidden = visible.length > 0;
    get('mailbox-empty').textContent = !configured ? 'Dodaj skrzynkę, aby zobaczyć wiadomości.' : !messages.length ? 'Ten folder jest pusty.' : 'Brak wiadomości pasujących do filtrów.';
    for (const message of visible) {
      const item = document.createElement('button'); item.type = 'button'; item.className = 'mailbox-message ' + mailboxLayout['mailbox-message'];
      item.dataset.unread = String(message.unread); item.setAttribute('aria-pressed', String(selected === message.id));
      item.innerHTML = `<span class="mailbox-avatar ${mailboxLayout["mailbox-avatar"]} shrink-0 basis-[34px] inline-flex items-center justify-center size-[34px]"></span><span class="mailbox-message-text ${mailboxLayout["mailbox-message-text"]}"><strong></strong><span></span></span><time></time>`;
      item.querySelector('.mailbox-avatar')!.textContent = message.from.slice(0, 2).toLocaleUpperCase('pl');
      item.querySelector('strong')!.textContent = message.from;
      item.querySelector('.mailbox-message-text > span')!.textContent = message.subject;
      item.querySelector('time')!.textContent = message.date ? new Date(message.date).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) : '';
      item.onclick = () => void openMessage(message);
      get('mailbox-list').append(item);
    }
  }
  async function openMessage(message: Message) {
    selected = message.id; const ticket = ++revision; render();
    root!.classList.add('is-reading'); get('reader-empty').hidden = true; get('message-detail').hidden = false;
    get('message-subject').textContent = message.subject; get('message-from').textContent = message.from;
    get('sender-avatar').textContent = message.from.slice(0, 2).toLocaleUpperCase('pl');
    get('message-date').textContent = message.date ? new Date(message.date).toLocaleString('pl-PL') : '';
    get('reader-status').textContent = message.unread ? 'Nieprzeczytana' : 'Przeczytana';
    get('message-to').textContent = ''; get('message-body').textContent = 'Pobieranie treści wiadomości…';
    get('message-attachments').replaceChildren(); get('message-subject').focus();
    get<HTMLButtonElement>('mailbox-reply').hidden = false;
    try {
      const data = await request({ action: 'message', folder, id: message.id });
      if (ticket !== revision) return;
      get('message-to').textContent = data.to ? 'Do: ' + data.to : '';
      const body = get('message-body'); body.replaceChildren();
      if (data.html) {
        const template = document.createElement('template'); template.innerHTML = data.html;
        template.content.querySelectorAll('script,style,link,meta,iframe,object,embed,form,img,video,audio,source').forEach(node => node.remove());
        template.content.querySelectorAll('*').forEach(node => Array.from(node.attributes).forEach(attribute => {
          if (/^on/i.test(attribute.name) || attribute.name === 'style') node.removeAttribute(attribute.name);
          if (attribute.name === 'href' && !/^(https?:|mailto:|tel:)/i.test(attribute.value.trim())) node.removeAttribute(attribute.name);
        }));
        body.append(template.content.cloneNode(true));
      }
      if (!body.textContent?.trim()) body.textContent = data.text || 'Wiadomość nie zawiera treści.';
      for (const attachment of data.attachments || []) {
        const item = document.createElement('li'); item.textContent = attachment.filename + ' · ' + Math.ceil(attachment.size / 1024) + ' KB';
        get('message-attachments').append(item);
      }
    } catch (error) { if (ticket === revision) get('message-body').textContent = errorText(error); }
  }
  async function loadMessages() {
    resetReader(); const expected = revision;
    setLoading(true);
    get('mailbox-feedback').textContent = '';
    messages = []; render(); get('mailbox-empty').hidden = true;
    try {
      const data = await request({ action: 'messages', folder });
      if (expected !== revision) return;
      messages = data.messages || []; render(); get('mailbox-feedback').textContent = '';
    } catch (error) { if (expected === revision) { get('mailbox-feedback').textContent = errorText(error); get('mailbox-empty').textContent = 'Nie udało się pobrać wiadomości. Kliknij „Odśwież”.'; } }
    finally { setLoading(false); }
  }
  async function load() {
    setLoading(true);
    get('mailbox-feedback').textContent = '';
    try {
      const data = await request(); presets = data.providers || {};
      if (!data.mailbox) { get('mailbox-feedback').textContent = ''; setProvider(); return; }
      configured = true;
      for (const [name, value] of Object.entries(data.mailbox)) if (field(name)) field(name).value = String(value);
      field('password').required = false;
      get('mailbox-address').textContent = data.mailbox.email;
      get('mailbox-provider').textContent = data.mailbox.provider.toUpperCase();
      get('settings-label').textContent = 'Ustawienia skrzynki';
      if (refresh) refresh.disabled = false;
      const folders = await request({ action: 'folders' });
      get('mailbox-folders').replaceChildren();
      for (const entry of folders.folders) {
        const button = document.createElement('button'); button.type = 'button'; button.textContent = entry.name;
        if (entry.path === folder) button.setAttribute('aria-current', 'page');
        button.onclick = () => {
          folder = entry.path; get('folder-title').textContent = entry.name;
          get('mailbox-folders').querySelectorAll('button').forEach(item => item.removeAttribute('aria-current'));
          button.setAttribute('aria-current', 'page'); void loadMessages();
        };
        get('mailbox-folders').append(button);
      }
      await loadMessages();
    } catch (error) { get('mailbox-feedback').textContent = errorText(error); }
    finally { setLoading(false); }
  }
  function setProvider() {
    const preset = presets[field('provider').value]; if (!preset) return;
    field('imapHost').value = preset.imapHost; field('smtpHost').value = preset.smtpHost;
  }
  get('mailbox-settings').onclick = () => { get('mailbox-dialog-feedback').textContent = ''; dialog.showModal(); };
  get('mailbox-close').onclick = get('mailbox-cancel').onclick = () => dialog.close();
  get('reader-back').onclick = () => { resetReader(); render(); };
  get('mailbox-reply').onclick = () => {
    if (!selected) return;
    get('mailbox-reply-recipient').textContent = `Do: ${get('message-from').textContent || 'nadawcy'}`;
    get<HTMLTextAreaElement>('mailbox-reply-body').value = '';
    get('mailbox-reply-feedback').textContent = '';
    replyDialog.showModal(); get<HTMLTextAreaElement>('mailbox-reply-body').focus();
  };
  get('mailbox-reply-close').onclick = get('mailbox-reply-cancel').onclick = () => replyDialog.close();
  get<HTMLFormElement>('mailbox-reply-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = get<HTMLFormElement>('mailbox-reply-form').querySelector<HTMLButtonElement>('[type=submit]')!;
    const body = get<HTMLTextAreaElement>('mailbox-reply-body').value;
    button.disabled = true; get('mailbox-reply-feedback').textContent = 'Wysyłanie odpowiedzi…';
    try {
      const data = await request({ action: 'reply', folder, id: selected, body });
      get('mailbox-reply-feedback').textContent = `Odpowiedź wysłana do ${data.to || get('message-from').textContent || 'odbiorcy'}.`;
      setTimeout(() => { if (replyDialog.open) replyDialog.close(); }, 900);
    } catch (error) { get('mailbox-reply-feedback').textContent = errorText(error); }
    finally { button.disabled = false; }
  });
  field('provider').addEventListener('change', setProvider);
  get('mailbox-search').addEventListener('input', render); get('unread-only').addEventListener('change', render);
  if (refresh) refresh.onclick = () => void load();
  form.addEventListener('submit', async event => {
    event.preventDefault(); submit.disabled = true; form.setAttribute('aria-busy', 'true');
    get('mailbox-dialog-feedback').textContent = 'Zapisywanie i sprawdzanie połączenia…';
    try {
      await request(Object.fromEntries(new FormData(form))); field('password').value = '';
      dialog.close(); await load();
    } catch (error) { get('mailbox-dialog-feedback').textContent = errorText(error); }
    finally { submit.disabled = false; form.removeAttribute('aria-busy'); }
  });
  submit.disabled = false;
  const url = new URL(location.href);
  if (url.searchParams.has('password')) {
    for (const key of ['provider','email','password','imapHost','imapPort','smtpHost','smtpPort']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }
  void load();
}
