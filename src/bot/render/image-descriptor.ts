import type { TelegramBlock, TelegramRichBlock } from "./types.js";

export type ImageDescriptor = Extract<TelegramBlock, { type: "image" }>;
const PREFIX = "otb-image:";

export function imageDescriptorMedia(image: ImageDescriptor): string {
  return PREFIX + JSON.stringify(image);
}

export function getImageDescriptor(block: TelegramRichBlock): ImageDescriptor | undefined {
  const media = block.type === "photo" ? block.photo.media : undefined;
  if (typeof media !== "string" || !media.startsWith(PREFIX)) {
    return undefined;
  }
  return JSON.parse(media.slice(PREFIX.length)) as ImageDescriptor;
}
