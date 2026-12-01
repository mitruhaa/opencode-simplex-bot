import { config } from "../config.js";
import { OWNER_CHAT_ID } from "../chat/owner.js";
import type { ChatContext, ChatRouter } from "../chat/context.js";
import { getCurrentProject, setSelectionChangeListener } from "../app/stores/settings-store.js";
import type { AppContainer } from "../app/bootstrap/app-container.js";
import {
  configureAttachPresentation,
  restoreAttachedCurrentSession,
} from "../app/services/attach-service.js";
import { refreshModelViewsAfterLateCatalogSettle } from "./services/model-views.js";
import { logger } from "../utils/logger.js";
import { safeBackgroundTask } from "../utils/safe-background-task.js";
import { LocalCommandRegistry } from "../app/services/local-command-registry.js";
import { registerCallbackRouter } from "./callbacks/callback-router.js";
import {
  dispatchNextQueuedPrompt,
  initializePromptQueueDispatch,
} from "./handlers/prompt-queue-dispatch.js";
import { initializePromptHandover } from "./handlers/prompt-handover.js";
import { interactionGuardMiddleware } from "./middleware/interaction-guard.js";
import {
  ensureCommandsInitialized,
  registerCommandRouter,
} from "./routers/command-router.js";
import { registerMessageRouter } from "./routers/message-router.js";
import { BOT_COMMANDS } from "./commands/definitions.js";
import { MediaGroupAttachmentHandler } from "./handlers/media-group-handler.js";
import { createAttachPresentation } from "./services/attach-presentation.js";
import { retireDashboardCard } from "./dashboard/dashboard-card.js";
import { getDashboardSelection } from "./keyboards/dashboard-button.js";
import {
  readOpenCodeConnection,
  updateOpenCodeConnectionNotice,
} from "./services/opencode-connection-notice.js";

/** Registers the bot's handlers on the transport's router and wires the app container to it. */
export function registerBotHandlers(
  container: AppContainer,
  router: ChatRouter,
  localCommandRegistry = LocalCommandRegistry.empty(),
): void {
  container.resetInteractions("bot_startup");
  container.attachManager.clear("bot_startup");
  container.resetRuntimeStreams("bot_startup");

  container.keyboardManager.beginStartup();
  configureAttachPresentation(createAttachPresentation(container));
  setSelectionChangeListener(() => {
    retireDashboardCard(router.api, container.dashboardCardManager);
    container.sessionMetricsManager.clear();
    if (container.keyboardManager.isInitialized()) container.keyboardManager.clearContext();
  });

  container.setTelegramContext(router, OWNER_CHAT_ID);

  initializePromptQueueDispatch({ ...container, bot: router });
  initializePromptHandover({ ...container, bot: router }, dispatchNextQueuedPrompt);

  container.setReadyRestoreHandler(async (reason) => {
    const chatId = OWNER_CHAT_ID;
    if (reason.startsWith("opencode_start_") || container.opencodeReadyLifecycle.startingManually) {
      await updateOpenCodeConnectionNotice(chatId, container, true);
    } else {
      safeBackgroundTask({
        taskName: "bot.opencodeConnectionReady",
        task: () => updateOpenCodeConnectionNotice(chatId, container),
      });
    }
    const restored = await restoreAttachedCurrentSession({
      ...container,
      bot: router,
      chatId,
      forceFullRestore: true,
    });
    refreshModelViewsAfterLateCatalogSettle(container, reason);

    if (restored) {
      logger.info(`[Bot] Restored followed session after OpenCode ready: reason=${reason}`);
      return;
    }

    const currentProject = getCurrentProject();
    if (config.bot.trackBackgroundSessions && currentProject?.worktree) {
      await container.ensureEventSubscription(currentProject.worktree);
      logger.info(
        `[Bot] Started background session tracking after OpenCode ready: reason=${reason}, directory=${currentProject.worktree}`,
      );
    }
  });

  container.startHeartbeat();

  router.use((ctx, next) => {
    logger.debug(
      `[Bot] Incoming update: hasCallbackQuery=${!!ctx.callbackQuery}, hasMessage=${!!ctx.message}`,
    );
    return next();
  });

  router.use((ctx, next) => ensureCommandsInitialized(ctx, next, localCommandRegistry));
  const mediaGroups = new MediaGroupAttachmentHandler({ ...container, bot: router });
  const guardDeps = {
    ...container,
    localCommandRegistry,
    rejectCompactionAlbum: (ctx: ChatContext) => mediaGroups.rejectDuringCompaction(ctx),
  };
  router.use((ctx, next) => interactionGuardMiddleware(ctx, next, guardDeps));

  registerCommandRouter(router, { container, localCommandRegistry });
  registerCallbackRouter(router, { container });
  registerMessageRouter(router, { container, mediaGroups });

  void router.api
    .setMyCommands([...BOT_COMMANDS, ...localCommandRegistry.definitions()])
    .catch((error) => logger.warn("[Bot] Could not publish the command list", error));
}

/** Restores the followed session and sends the startup notice once the owner can be reached. */
export function restoreFollowedSessionOnStart(router: ChatRouter, container: AppContainer): void {
  const chatId = OWNER_CHAT_ID;
  const { attachManager, keyboardManager } = container;
  keyboardManager.initialize(router.api, chatId);
  safeBackgroundTask({
    taskName: "bot.restoreAfterStart",
    task: async () => {
      let status = await readOpenCodeConnection(container);
      if (status.connection && getDashboardSelection().session) {
        await restoreAttachedCurrentSession({
          ...container,
          bot: router,
          chatId,
          forceFullRestore: true,
        });
        status = await readOpenCodeConnection(container);
      }
      await keyboardManager.sendStartupUpdate(chatId, status, (session) =>
        attachManager.isAttachedSession(session.id, session.directory),
      );
    },
  });
}
