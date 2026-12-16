export function createDesktopHideBridge(port: {
  listen: (receive: (token: unknown) => void) => () => void;
  reply: (value: { token: string; allow: boolean }) => void;
}) {
  return Object.freeze({
    onPrepareHide: (handler: () => boolean) =>
      port.listen((token) => {
        if (typeof token !== "string" || !/^[a-f0-9-]{36}$/i.test(token)) return;
        let allow = false;
        try {
          allow = handler() === true;
        } catch {
          allow = false;
        }
        port.reply({ token, allow });
      })
  });
}
