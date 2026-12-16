import {
  installationRequestSchema,
  installationStateSchema,
  maintenanceRequestSchema,
  type DesktopUpdateBridge,
  type MaintenanceRequest
} from "../shared/application/update-maintenance-contract";

export function createDesktopUpdateBridge(port: {
  listen: (handler: (request: unknown) => void) => () => void;
  reply: (value: MaintenanceRequest & { allow: boolean }) => void;
  invoke: (input: unknown) => Promise<unknown>;
}): DesktopUpdateBridge {
  const invoke = async (input: unknown) => {
    const result = await port.invoke(installationRequestSchema.parse(input));
    return installationStateSchema.parse(result);
  };
  return Object.freeze({
    onMaintenance: (handler) => {
      let attached = true;
      const detach = port.listen((value) => {
        const parsed = maintenanceRequestSchema.safeParse(value);
        if (!parsed.success || !attached) return;
        void Promise.resolve()
          .then(() => handler(parsed.data))
          .then(
            (allowed) => {
              if (attached) port.reply({ ...parsed.data, allow: allowed === true });
            },
            () => {
              if (attached) port.reply({ ...parsed.data, allow: false });
            }
          )
          .catch(() => undefined);
      });
      return () => {
        attached = false;
        detach();
      };
    },
    getInstallState: () => invoke({ action: "status" }),
    installUpdate: (offerId) => invoke({ action: "install", offerId }),
    recoverUpdate: () => invoke({ action: "recover" })
  });
}
