import type { Order, Snapshot } from "../../lib/order-office";
import type { Tools, ToolCommand } from "../../lib/order-tools";
export type ToolProps = {
  tools: Tools;
  state: Snapshot;
  orders: Order[];
  save: (command: ToolCommand) => Promise<boolean>;
  busy: boolean;
  error: string;
  clear: () => void;
  selection?: Set<string>;
};
export const dialogProps = {
  open: true,
  width: 740,
  maskClosable: false,
  cancelText: "Anuluj",
  className: "!pb-0 min-w-0",
  classNames: {
    content: "flex max-h-[calc(100dvh_-_3rem)] flex-col !p-0",
    header: "shrink-0 !mb-0",
    body: "min-h-0 overflow-y-auto overscroll-contain",
    footer: "shrink-0 !mt-0 flex flex-wrap justify-end gap-y-2",
  },
};
