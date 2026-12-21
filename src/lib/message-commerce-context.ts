export type ConversationProduct = {
  id: string; name: string; sku?: string; quantity?: number; imageUrl?: string;
  price?: string; currency?: string; url?: string;
};
export type ConversationOrder = {
  id: string; related: boolean; createdAt?: string; status?: string;
  total?: string; currency?: string; products: ConversationProduct[];
};
export type MessageCommerceContext = {
  products: ConversationProduct[]; orders: ConversationOrder[]; warnings: string[];
  nextOffset: number | null; scope: string;
};
