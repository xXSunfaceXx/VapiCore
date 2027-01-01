import type { WorkspacePage } from "../../shared/application/workspace-window-contract";
import { ShoppingMissingCancelled } from "./shopping-missing-service";
import { diagnosticAction, recordActionResult } from "./diagnostic-actions";
import { applyViewportZoom } from "./viewport";
import { zoomRequestSchema } from "../../shared/application/scale-contract";
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import type { TrustedSenderRegistry } from "../trusted-ipc";
import type { ProfileService } from "./profile-service";
import { profileIpcErrorCode } from "./profile-ipc-error";
import {
  profileCommands,
  profileChannel,
  type ProfileCommand
} from "../../shared/application/profile-bridge";

export const registerProfileIpc = (options: {
  ipcMain: Pick<IpcMain, "handle" | "removeHandler">;
  registry: TrustedSenderRegistry;
  service: ProfileService;
  documentUrl: string;
  draftScope?: (sender: number) => WorkspacePage | null;
  coordinate?: <T>(sender: number, command: ProfileCommand, action: () => Promise<T>) => Promise<T>;
}) => {
  const channels: string[] = [];
  const trusted = (event: IpcMainInvokeEvent, command?: ProfileCommand) => {
    if (options.registry.assertTrustedSender(event) !== "main") return false;
    if (command === "printLabels") {
      const page = options.draftScope?.(event.sender.id);
      if (page != null && page !== "labels") return false;
    }
    const address = new URL(event.senderFrame!.url);
    address.hash = "";
    return address.href === options.documentUrl;
  };
  try {
    for (const command of Object.keys(profileCommands) as ProfileCommand[]) {
      const contract = profileCommands[command];
      const channel = profileChannel(command);
      options.ipcMain.handle(channel, async (event, ...args: unknown[]) => {
        try {
          if (!trusted(event, command)) return { ok: false, error: { code: "IPC_DENIED" } };
        } catch {
          return { ok: false, error: { code: "IPC_DENIED" } };
        }
        const request = contract.input.safeParse(args[0]);
        if (args.length > 1 || !request.success) return { ok: false, error: { code: "INVALID_INPUT" } };
        const detail = diagnosticAction(command, request.data);
        const record = options.service.recordDiagnostic;
        if (detail && command !== "stepRecipeImportFolder") record?.("INFO", "action:started", detail);
        try {
          const perform = async () => {
            let result: unknown;
            if (command === "getCalculatorDraft") {
              result = await options.service.getCalculatorDraft(options.draftScope?.(event.sender.id));
            } else if (command === "saveCalculatorDraft") {
              result = await options.service.saveCalculatorDraft(
                request.data,
                options.draftScope?.(event.sender.id)
              );
            } else if (command === "setUiZoom") {
              result = applyViewportZoom(event.sender, zoomRequestSchema.parse(request.data));
            } else if (command === "importOpenPgpCertificate") {
              result = await options.service.importOpenPgpCertificate(event.sender.id, request.data, () =>
                trusted(event)
              );
            } else if (command === "exportDatabaseBackupZip") {
              result = await options.service.exportDatabaseBackupZip(() => trusted(event));
            } else if (command === "pickCategoryIcon") {
              result = await options.service.pickCategoryIcon(event.sender.id, () => trusted(event));
            } else if (command === "printLabels") {
              result = await options.service.printLabels(event.sender, request.data, () =>
                trusted(event, command)
              );
            } else if (command === "unlock") {
              result = await options.service.unlock(request.data, event.sender.id);
            } else if (command === "setup") {
              result = await options.service.setup(request.data, event.sender.id);
            } else if (
              command === "queryAromaMap" ||
              command === "queryAromaTable" ||
              command === "cancelAromaMap" ||
              command === "releaseAromaMap" ||
              command === "getAromaMapChoices" ||
              command === "queryAromaMapDetails" ||
              command === "scanMissingShoppingFlavors" ||
              command === "getShoppingMissingProgress" ||
              command === "cancelShoppingMissingScan"
            ) {
              result = await options.service[command](request.data, event.sender.id);
            } else if (
              command === "beginSetupTotp" ||
              command === "prepareDatabaseFactor" ||
              command === "cancelDatabaseFactor" ||
              command === "changeDatabaseFactor" ||
              command === "loadAtfUsage" ||
              command === "cancelAtfUsage" ||
              command === "confirmSetupTotp" ||
              command === "cancelSetupTotp" ||
              command === "copyTotpSecret" ||
              command === "previewDataReset" ||
              command === "commitDataReset" ||
              command === "changeDiagnostics" ||
              command === "clearDiagnosticLog" ||
              command === "createDiagnosticReport" ||
              command === "saveDiagnosticReport" ||
              command === "copyDiagnosticReport" ||
              command === "pickDatabaseImport" ||
              command === "discardDatabaseImport" ||
              command === "commitDatabaseImport" ||
              command === "renameDatabaseFile" ||
              command === "pickProfileLocation" ||
              command === "discardProfileLocation" ||
              command === "commitProfileLocation" ||
              command === "completeProfileSwitch" ||
              command === "restoreBackup" ||
              command === "completeBackupRestore" ||
              command === "beginTotp" ||
              command === "confirmTotp" ||
              command === "activateTotp" ||
              command === "cancelTotp" ||
              command === "pickTranslation" ||
              command === "commitTranslation" ||
              command === "discardTranslation" ||
              command === "removeTranslation"
            ) {
              result = await options.service[command](event.sender.id, request.data);
            } else {
              result = await options.service[command](request.data);
            }
            return result;
          };
          const result = options.coordinate
            ? await options.coordinate(event.sender.id, command, perform)
            : await perform();
          const validated = contract.output.safeParse(command === "cancelTotp" ? null : result);
          if (!validated.success) {
            if (command !== "reportRendererDiagnostic")
              options.service.reportIpcFailure?.(command, "IPC_PROTOCOL_ERROR", detail?.method);
            return { ok: false, error: { code: "IPC_PROTOCOL_ERROR" } };
          }
          if (record && detail) recordActionResult(record, command, detail, validated.data);
          return { ok: true, value: validated.data };
        } catch (error) {
          const code = profileIpcErrorCode(command, error);
          if (
            error instanceof ShoppingMissingCancelled ||
            code === "DB_FACTOR_CANCELLED" ||
            code === "ATF_USAGE_CANCELLED"
          ) {
            if (detail) record?.("INFO", "action:cancelled", detail);
          } else if (command !== "reportRendererDiagnostic") {
            options.service.reportIpcFailure?.(command, code, detail?.method);
          }
          return { ok: false, error: { code } };
        }
      });
      channels.push(channel);
    }
  } catch (error) {
    for (const channel of channels) options.ipcMain.removeHandler(channel);
    throw error;
  }
  return () => {
    for (const channel of channels.splice(0)) options.ipcMain.removeHandler(channel);
  };
};
