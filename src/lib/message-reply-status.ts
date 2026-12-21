export type ReplyStatusMessage = { createdAt: string; author: { login?: string } };

/** Messages can arrive in either order; unread state does not indicate who should reply. */
export function messageNeedsReply(messages: ReplyStatusMessage[], buyer: string): boolean | undefined {
  const latest = messages.reduce<ReplyStatusMessage | undefined>((current, message) =>
    !current || Date.parse(message.createdAt) > Date.parse(current.createdAt) ? message : current, undefined);
  if (!latest?.author?.login || !buyer) return undefined;
  return latest.author.login.toLocaleLowerCase() === buyer.toLocaleLowerCase();
}
