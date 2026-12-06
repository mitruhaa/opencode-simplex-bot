import type { ChatContext } from "../../chat/context.js";
import { runtimeCallback } from "../menus/runtime-settings.js";
import { showAgentSelectionMenu } from "../menus/agent-selection-menu.js";
import { showModelSelectionMenu } from "../menus/model-selection-menu.js";
import type { AppContainer } from "../../app/bootstrap/app-container.js";
import {
  getDeleteCompactProgressOnFinish,
  getOutputMode,
  getPromptQueueMode,
  getResponseStreamingMode,
  getSendDiffFileAttachments,
  getShowAssistantRunFooter,
  getShowBackgroundSessionNotifications,
  getShowThinkingContent,
  setDeleteCompactProgressOnFinish,
  setOutputMode,
  setPromptQueueMode,
  setShowBackgroundSessionNotifications,
  setResponseStreamingMode,
  setSendDiffFileAttachments,
  setShowAssistantRunFooter,
  setShowThinkingContent,
  type PromptQueueMode,
  type ResponseStreamingMode,
} from "../../app/stores/settings-store.js";
import { t } from "../../i18n/index.js";
import { opencodeServerVersion } from "../../opencode/client.js";
import { logger } from "../../utils/logger.js";
import { appendInlineMenuCancelButton, ensureActiveInlineMenu } from "../menus/inline-menu.js";
import {
  buildSettingsMenuView,
  SETTINGS_ASSISTANT_FOOTER_CALLBACK,
  SETTINGS_BACKGROUND_NOTIFICATIONS_CALLBACK,
  SETTINGS_CALLBACK_PREFIX,
  SETTINGS_COMPACT_OUTPUT_CALLBACK,
  SETTINGS_DELETE_PROGRESS_ON_FINISH_CALLBACK,
  SETTINGS_DIFF_FILES_CALLBACK,
  SETTINGS_PROMPT_QUEUE_CALLBACK,
  SETTINGS_RESPONSE_STREAMING_CALLBACK,
  SETTINGS_THINKING_CONTENT_CALLBACK,
} from "../menus/settings-menu.js";

/** V2 cycles Off → Queue → Steer; V1 toggles its own queue on and off. */
function getNextPromptQueueMode(mode: PromptQueueMode): PromptQueueMode {
  if (mode === "off") {
    return "queue";
  }

  if (mode === "queue" && opencodeServerVersion === "v2") {
    return "steer";
  }

  return "off";
}

function getNextResponseStreamingMode(mode: ResponseStreamingMode): ResponseStreamingMode {
  return mode === "edit" ? "off" : "edit";
}

export type SettingsCallbackDeps = Pick<AppContainer, "interactionManager">;

export async function handleSettingsCallback(
  ctx: ChatContext,
  deps: SettingsCallbackDeps,
): Promise<boolean> {
  const callbackData = ctx.callbackQuery?.data;

  if (!callbackData?.startsWith(SETTINGS_CALLBACK_PREFIX)) {
    return false;
  }

  const isActiveMenu = await ensureActiveInlineMenu(ctx, "settings", deps);
  if (!isActiveMenu) {
    return true;
  }

  try {
    if (callbackData === "settings:runtime" || callbackData.startsWith("settings:runtime:")) {
      await runtimeCallback(ctx, deps, callbackData);
      return true;
    }
    if (callbackData === "settings:model" || callbackData === "settings:agent") {
      await ctx.answerCallbackQuery();
      const showMenu = callbackData === "settings:model" ? showModelSelectionMenu : showAgentSelectionMenu;
      await showMenu(ctx, deps);
      return true;
    }
    if (callbackData === SETTINGS_COMPACT_OUTPUT_CALLBACK) {
      const mode = getOutputMode();
      setOutputMode(mode === "full" ? "compact" : mode === "compact" ? "minimal" : "full");
      const { text, keyboard } = buildSettingsMenuView();
      await ctx.answerCallbackQuery({ text: t("settings.saved") });
      await ctx.editMessageText(text, {
        reply_markup: appendInlineMenuCancelButton(keyboard, "settings"),
      });
      return true;
    }

    if (callbackData === SETTINGS_DELETE_PROGRESS_ON_FINISH_CALLBACK) {
      setDeleteCompactProgressOnFinish(!getDeleteCompactProgressOnFinish());
      const { text, keyboard } = buildSettingsMenuView();
      await ctx.answerCallbackQuery({ text: t("settings.saved") });
      await ctx.editMessageText(text, {
        reply_markup: appendInlineMenuCancelButton(keyboard, "settings"),
      });
      return true;
    }

    if (callbackData === SETTINGS_THINKING_CONTENT_CALLBACK) {
      setShowThinkingContent(!getShowThinkingContent());
      const { text, keyboard } = buildSettingsMenuView();
      await ctx.answerCallbackQuery({ text: t("settings.saved") });
      await ctx.editMessageText(text, {
        reply_markup: appendInlineMenuCancelButton(keyboard, "settings"),
      });
      return true;
    }

    if (callbackData === SETTINGS_RESPONSE_STREAMING_CALLBACK) {
      setResponseStreamingMode(getNextResponseStreamingMode(getResponseStreamingMode()));
      const { text, keyboard } = buildSettingsMenuView();
      await ctx.answerCallbackQuery({ text: t("settings.saved") });
      await ctx.editMessageText(text, {
        reply_markup: appendInlineMenuCancelButton(keyboard, "settings"),
      });
      return true;
    }

    if (callbackData === SETTINGS_DIFF_FILES_CALLBACK) {
      setSendDiffFileAttachments(!getSendDiffFileAttachments());
      const { text, keyboard } = buildSettingsMenuView();
      await ctx.answerCallbackQuery({ text: t("settings.saved") });
      await ctx.editMessageText(text, {
        reply_markup: appendInlineMenuCancelButton(keyboard, "settings"),
      });
      return true;
    }

    if (callbackData === SETTINGS_PROMPT_QUEUE_CALLBACK) {
      setPromptQueueMode(getNextPromptQueueMode(getPromptQueueMode()));
      const { text, keyboard } = buildSettingsMenuView();
      await ctx.answerCallbackQuery({ text: t("settings.saved") });
      await ctx.editMessageText(text, {
        reply_markup: appendInlineMenuCancelButton(keyboard, "settings"),
      });
      return true;
    }

    if (callbackData === SETTINGS_ASSISTANT_FOOTER_CALLBACK) {
      setShowAssistantRunFooter(!getShowAssistantRunFooter());
      const { text, keyboard } = buildSettingsMenuView();
      await ctx.answerCallbackQuery({ text: t("settings.saved") });
      await ctx.editMessageText(text, {
        reply_markup: appendInlineMenuCancelButton(keyboard, "settings"),
      });
      return true;
    }

    if (callbackData === SETTINGS_BACKGROUND_NOTIFICATIONS_CALLBACK) {
      setShowBackgroundSessionNotifications(!getShowBackgroundSessionNotifications());
      const { text, keyboard } = buildSettingsMenuView();
      await ctx.answerCallbackQuery({ text: t("settings.saved") });
      await ctx.editMessageText(text, {
        reply_markup: appendInlineMenuCancelButton(keyboard, "settings"),
      });
      return true;
    }

    await ctx.answerCallbackQuery({ text: t("callback.processing_error") });
    return true;
  } catch (error) {
    logger.error("[Settings] Error handling settings callback:", error);
    await ctx.answerCallbackQuery({ text: t("callback.processing_error") }).catch(() => {});
    return true;
  }
}
