import { InlineKeyboard } from "../../chat/keyboards.js";
import {
  getDeleteCompactProgressOnFinish,
  getOutputMode,
  getPromptQueueMode,
  getResponseStreamingMode,
  getSendDiffFileAttachments,
  getShowAssistantRunFooter,
  getShowBackgroundSessionNotifications,
  getShowThinkingContent,
  type PromptQueueMode,
  type ResponseStreamingMode,
} from "../../app/stores/settings-store.js";
import { t } from "../../i18n/index.js";
import { opencodeServerVersion } from "../../opencode/client.js";

export const SETTINGS_CALLBACK_PREFIX = "settings:";
export const SETTINGS_COMPACT_OUTPUT_CALLBACK = `${SETTINGS_CALLBACK_PREFIX}compact_output`;
export const SETTINGS_DELETE_PROGRESS_ON_FINISH_CALLBACK = `${SETTINGS_CALLBACK_PREFIX}delete_progress_on_finish`;
export const SETTINGS_THINKING_CONTENT_CALLBACK = `${SETTINGS_CALLBACK_PREFIX}thinking_content`;
export const SETTINGS_RESPONSE_STREAMING_CALLBACK = `${SETTINGS_CALLBACK_PREFIX}response_streaming`;
export const SETTINGS_DIFF_FILES_CALLBACK = `${SETTINGS_CALLBACK_PREFIX}diff_files`;
export const SETTINGS_ASSISTANT_FOOTER_CALLBACK = `${SETTINGS_CALLBACK_PREFIX}assistant_footer`;
export const SETTINGS_BACKGROUND_NOTIFICATIONS_CALLBACK = `${SETTINGS_CALLBACK_PREFIX}background_notifications`;
export const SETTINGS_PROMPT_QUEUE_CALLBACK = `${SETTINGS_CALLBACK_PREFIX}prompt_queue`;

export function formatBooleanSettingValue(enabled: boolean): string {
  return enabled ? t("settings.value.on") : t("settings.value.off");
}

/** V2 names the three modes; V1 has only the bot's own queue, so it stays On/Off. */
export function formatPromptQueueModeValue(mode: PromptQueueMode): string {
  if (opencodeServerVersion !== "v2") {
    return formatBooleanSettingValue(mode !== "off");
  }

  if (mode === "queue") {
    return t("settings.prompt_queue.queue");
  }

  if (mode === "steer") {
    return t("settings.prompt_queue.steer");
  }

  return t("settings.value.off");
}

export function formatResponseStreamingModeValue(mode: ResponseStreamingMode): string {
  return t(`settings.response_streaming.${mode}`);
}

export function buildSettingsMenuView(): { text: string; keyboard: InlineKeyboard } {
  const outputMode = getOutputMode();
  const deleteCompactProgressOnFinish = getDeleteCompactProgressOnFinish();
  const showThinkingContent = getShowThinkingContent();
  const responseStreamingMode = getResponseStreamingMode();
  const sendDiffFileAttachments = getSendDiffFileAttachments();
  const showAssistantRunFooter = getShowAssistantRunFooter();
  const showBackgroundSessionNotifications = getShowBackgroundSessionNotifications();
  const promptQueueMode = getPromptQueueMode();
  const keyboard = new InlineKeyboard()
    .text(
      `${t("settings.output_mode")}: ${t(`settings.output_mode.${outputMode}`)}`,
      SETTINGS_COMPACT_OUTPUT_CALLBACK,
    );

  if (outputMode === "compact") {
    keyboard.row().text(
      `${t("settings.delete_progress_on_finish.label")}: ${formatBooleanSettingValue(deleteCompactProgressOnFinish)}`,
      SETTINGS_DELETE_PROGRESS_ON_FINISH_CALLBACK,
    );
  } else if (outputMode === "full") {
    keyboard.row().text(
      `${t("settings.thinking_content.label")}: ${formatBooleanSettingValue(showThinkingContent)}`,
      SETTINGS_THINKING_CONTENT_CALLBACK,
    );

    keyboard.row().text(
      `${t("settings.diff_files.label")}: ${formatBooleanSettingValue(sendDiffFileAttachments)}`,
      SETTINGS_DIFF_FILES_CALLBACK,
    );
  }

  keyboard
    .row()
    .text(
      `${t("settings.response_streaming.label")}: ${formatResponseStreamingModeValue(responseStreamingMode)}`,
      SETTINGS_RESPONSE_STREAMING_CALLBACK,
    )
    .row()
    .text(
      `${t("settings.assistant_footer.label")}: ${formatBooleanSettingValue(showAssistantRunFooter)}`,
      SETTINGS_ASSISTANT_FOOTER_CALLBACK,
    )
    .row()
    .text(
      `${t("settings.background_notifications.label")}: ${formatBooleanSettingValue(showBackgroundSessionNotifications)}`,
      SETTINGS_BACKGROUND_NOTIFICATIONS_CALLBACK,
    )
    .row()
    .text(
      `${t("settings.prompt_queue.label")}: ${formatPromptQueueModeValue(promptQueueMode)}`,
      SETTINGS_PROMPT_QUEUE_CALLBACK,
    )
    .row().text(t("model.menu.select"), "settings:model")
    .row().text(t("agent.menu.select"), "settings:agent")
    .row().text(t("settings.runtime.label"), "settings:runtime");

  return {
    text: t("settings.menu.title"),
    keyboard,
  };
}
