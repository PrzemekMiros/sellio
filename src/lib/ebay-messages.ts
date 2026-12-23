export type EbayMessage = {
  id: string; text: string; sender: string; recipient: string; createdAt: string;
  read: boolean; attachments: { name: string; url: string }[];
};
export type EbayConversation = { closed?: boolean; id: string; title: string; unread: number; latest: EbayMessage };
export type EbayMessagePage = {
  account: { id: string; username: string }; offset: number; total: number;
  conversations?: EbayConversation[]; messages?: EbayMessage[]; title?: string;
  warning?: string;
};
