import type { api } from "simplex-chat";

/**
 * The part of the SimpleX chat client the transport uses. Only `client.ts` creates the
 * real one; tests pass a fake.
 */
export type SimplexChat = Pick<
  api.ChatApi,
  | "sendChatCmd"
  | "apiUpdateChatItem"
  | "apiDeleteChatItems"
  | "apiChatItemReaction"
  | "apiReceiveFile"
  | "apiCancelFile"
  | "apiSetContactPrefs"
  | "apiListContacts"
  | "apiDeleteChat"
  | "wait"
  | "on"
  | "off"
>;

export interface SimplexPort {
  chat: SimplexChat;
  userId: number;
  /** A JPEG data URI preview for an image message, or null if the image cannot be read. */
  imagePreview(image: Uint8Array): Promise<string | null>;
}
