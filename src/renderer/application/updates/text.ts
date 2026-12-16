import { translate } from "../../translations/runtime";
import type { Language } from "../../labels";
import type { ProfileErrorCode } from "../../../shared/application/profile-bridge";
import texts from "./texts.json";
export type UpdateTextKey = keyof typeof texts.de;
export const updateText =
  (language: Language) =>
  (key: UpdateTextKey, values: Record<string, string | number> = {}) =>
    translate(texts, "updates", language, key, values);
export type UpdateText = ReturnType<typeof updateText>;
export const updateErrorText = (code: ProfileErrorCode): UpdateTextKey => {
  if (code === "UPDATE_CHANGED") return "changed";
  if (code === "UPDATE_BUSY") return "busy";
  if (code === "UPDATE_NOT_CONFIGURED") return "unconfigured";
  if (code === "NETWORK_DISABLED") return "offline";
  if (code === "UPDATE_CLEANUP_FAILED") return "cleanup";
  if (code === "UPDATE_FAILED") return "internal";
  return "readFailed";
};
