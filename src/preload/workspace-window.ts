import {
  workspaceChangeSchema,
  workspaceWindowRequestSchema,
  workspaceWindowResultSchema,
  type WorkspaceWindowBridge
} from "../shared/application/workspace-window-contract";

export function createWorkspaceWindowBridge(ports: {
  invoke: (value: unknown) => Promise<unknown>;
  listen: (receive: (value: unknown) => void) => () => void;
}): WorkspaceWindowBridge {
  const invoke = async (value: unknown) =>
    workspaceWindowResultSchema.parse(await ports.invoke(workspaceWindowRequestSchema.parse(value)));
  return Object.freeze({
    getWindowContext: () => invoke({ action: "context" }),
    retryTotpSetupView: () => invoke({ action: "retry-totp-setup" }),
    openPageWindow: (page) => invoke({ action: "open", page }),
    onWorkspaceChanged: (handler) =>
      ports.listen((value) => {
        const parsed = workspaceChangeSchema.safeParse(value);
        if (parsed.success) handler(parsed.data);
      })
  });
}
