import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Flex,
  Input,
  Select,
  theme,
} from "antd";
import { ReloadOutlined, SaveOutlined } from "@ant-design/icons";
import AdminAntProvider from "../ui/AdminAntProvider";
import { loadAnalytics } from "../../lib/analytics";
import { authenticatedFetch } from "../../lib/auth";
import {
  emptyOffice,
  normalize,
  type Order,
  type SourceOrder,
  type Snapshot,
} from "../../lib/order-office";
import {
  defaultTools,
  type ToolPage,
  type ToolCommand,
} from "../../lib/order-tools";
import OrderRules from "./OrderRules";
import OrderPrints from "./OrderPrints";
import type { ToolProps } from "./tool-props";

function Settings({ state, tools, busy, save }: ToolProps) {
  const [p, set] = useState(tools.prefs);
  const disabled = busy || !state.canManage;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card size="small" title="Lista i obsługa zamówień">
        <div className="flex flex-col gap-4">
          <label>
            Zamówienia na stronie
            <Select
              className="w-full"
              disabled={disabled}
              value={p.pageSize}
              options={[25, 50, 100].map((value) => ({
                value,
                label: String(value),
              }))}
              onChange={(pageSize) => set({ ...p, pageSize })}
            />
          </label>
          <label>
            Status dla nowych zamówień
            <Select
              className="w-full"
              disabled={disabled}
              value={p.defaultStatus}
              options={[
                { value: "", label: "Bez przypisania" },
                ...state.statusy.map((x) => ({ value: x.id, label: x.name })),
              ]}
              onChange={(defaultStatus) => set({ ...p, defaultStatus })}
            />
          </label>
          <Checkbox
            disabled={disabled}
            checked={p.scanner}
            onChange={(e) => set({ ...p, scanner: e.target.checked })}
          >
            Pokaż pole skanera na liście zamówień
          </Checkbox>
          <span className="text-sm text-[var(--muted)]">
            Po zeskanowaniu numeru lub identyfikatora zamówienia zatwierdź kod
            klawiszem Enter, aby otworzyć kartę.
          </span>
        </div>
      </Card>
      <Card size="small" title="Wydruki i pliki CSV">
        <div className="flex flex-col gap-4">
          <label>
            Nagłówek firmy
            <Input
              disabled={disabled}
              maxLength={300}
              value={p.company}
              onChange={(e) => set({ ...p, company: e.target.value })}
            />
          </label>
          <label>
            Domyślna stopka wydruków
            <Input.TextArea
              disabled={disabled}
              maxLength={500}
              value={p.footer}
              onChange={(e) => set({ ...p, footer: e.target.value })}
            />
          </label>
          <label>
            Separator CSV
            <Select
              className="w-full"
              disabled={disabled}
              value={p.separator}
              options={[
                { value: ";", label: "Średnik" },
                { value: ",", label: "Przecinek" },
                { value: "\t", label: "Tabulator" },
              ]}
              onChange={(separator) => set({ ...p, separator })}
            />
          </label>
        </div>
      </Card>
      <Button
        type="primary"
        icon={<SaveOutlined aria-hidden />}
        className="justify-self-end lg:col-span-2"
        disabled={disabled}
        loading={busy && state.canManage}
        onClick={() => save({ action: "preferences", prefs: p })}
      >
        Zapisz ustawienia
      </Button>
    </div>
  );
}
const descriptions = {
  "automatyczne-akcje":
    "Reguły działają w kolejności z listy. Zmiany dotyczą tylko SellNexo. Nowe zamówienia liczą się od aktywacji reguły.",
  "wydruki-i-eksporty":
    "Wybierz szablon i zamówienia. Podgląd uwzględnia zaznaczone pozycje spełniające filtry.",
  ustawienia: "Ustawienia wspólne dla użytkowników tej organizacji.",
};
type Props = { view: ToolPage; demo: boolean };
function Content({ view, demo }: Props) {
  const { token } = theme.useToken();
  const [state, set] = useState<Snapshot>({
    ...emptyOffice(),
    version: "",
    canManage: false,
    statusy: [],
  });
  const [orders, load] = useState<Order[]>([]);
  const [error, fail] = useState("");
  const [warning, warn] = useState("");
  const [busy, wait] = useState(true);
  const [ready, done] = useState(false);
  const [notice, notify] = useState("");
  const [selection, choose] = useState<Set<string>>();
  function clear() {
    fail("");
    notify("");
  }
  async function request(command?: ToolCommand) {
    const res = await authenticatedFetch(
      "/v1/admin/order-office?view=statusy",
      command
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ command, version: state.version }),
          }
        : {},
    );
    const payload = await res.json();
    if (!res.ok || !Array.isArray(payload?.statusy))
      throw Error(payload.error || "Błąd odczytu danych.");
    return payload as Snapshot;
  }
  async function refresh() {
    wait(true);
    clear();
    try {
      const [snapshot, sources] = await Promise.all([
        request(),
        view === "ustawienia"
          ? null
          : loadAnalytics<SourceOrder>().catch(() => ({
              entries: [],
              warnings: ["Nie udało się pobrać zamówień."],
            })),
      ]);
      const rows = (sources?.entries ?? [])
        .map((e) => normalize(e.order, e.provider, e.storeId, e.channel))
        .sort((a, b) => b.created.localeCompare(a.created));
      const warnings = sources?.warnings ?? [];
      if (/^#[a-f0-9-]{36}$/.test(location.hash)) {
        const key = "order-action:" + location.hash.slice(1);
        const ids = new Set<string>(
          JSON.parse(sessionStorage.getItem(key) || "[]"),
        );
        sessionStorage.removeItem(key);
        history.replaceState(
          history.state,
          "",
          location.pathname + location.search,
        );
        const matched = new Set(
          rows.filter((o) => ids.has(o.key)).map((o) => o.key),
        );
        if (matched.size !== ids.size)
          warnings.push("Nie wszystkie wybrane zamówienia są dostępne.");
        choose(matched);
      }
      warn(warnings.join(" "));
      load(rows);
      set(snapshot);
      done(true);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function save(command: ToolCommand) {
    if (!state.canManage || busy) return false;
    wait(true);
    clear();
    try {
      set(await request(command));
      notify(
        command.action === "execute"
          ? "Wykonano regułę dla zamówień: " + command.orders.length
          : "Zapisano zmiany.",
      );
      return true;
    } catch (e) {
      fail((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  }
  const props = {
    tools: state.tools ?? defaultTools(),
    state,
    orders,
    save,
    busy,
    error,
    clear,
    selection,
  };
  return (
    <Flex
      vertical
      gap={token.margin}
      data-order-tools={view}
      className="w-full min-w-0"
      aria-busy={busy}
    >
      <Flex wrap align="center" justify="space-between" gap={token.marginSM}>
        <span className="text-sm text-[var(--muted)]">
          {demo ? "Demo · " : ""}
          {descriptions[view]}
        </span>
        <Button
          disabled={busy}
          icon={<ReloadOutlined aria-hidden />}
          onClick={refresh}
        >
          Odśwież
        </Button>
      </Flex>
      {error && <Alert type="error" showIcon message={error} />}
      {warning && <Alert type="warning" showIcon message={warning} />}
      {notice && (
        <Alert
          type="success"
          showIcon
          closable
          onClose={clear}
          message={notice}
        />
      )}
      {ready && !state.canManage && (
        <Alert
          type="info"
          message="Konfigurację może zmienić właściciel lub administrator."
        />
      )}
      {selection && view === "automatyczne-akcje" && (
        <Alert
          type="info"
          message={
            "Test ograniczony do zaznaczonych zamówień · " + selection.size
          }
          action={
            <Button onClick={() => choose(undefined)}>
              Wszystkie zamówienia
            </Button>
          }
        />
      )}
      {view === "ustawienia" ? (
        <Settings key={state.version + ready} {...props} />
      ) : (
        <Card className="min-w-0" size="small">
          {view === "automatyczne-akcje" ? (
            <OrderRules {...props} />
          ) : (
            <OrderPrints {...props} />
          )}
        </Card>
      )}
    </Flex>
  );
}
export default function OrderTools(props: Props) {
  return (
    <AdminAntProvider>
      <Content {...props} />
    </AdminAntProvider>
  );
}
