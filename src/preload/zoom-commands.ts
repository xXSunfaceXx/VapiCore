import { zoomCommandChannel, type ZoomCommand } from "../shared/application/scale-contract";

export function listenZoomCommands(
  receive: (command: ZoomCommand) => void,
  listen: (channel: string, callback: (event: unknown, value: unknown) => void) => () => void
) {
  return listen(zoomCommandChannel, (_event, value) => {
    if (value === "increase" || value === "decrease" || value === "reset") receive(value);
  });
}
