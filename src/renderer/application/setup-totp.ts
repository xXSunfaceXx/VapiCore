import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { TotpEnrollment } from "../../shared/totp-contract";
import type { SetupTotpPrepared } from "../../shared/application/setup-totp-contract";
import { ApplicationError, createOperation, unwrap } from "./operation";

export function createSetupTotpStore(bridge: ProfileBridge) {
  const operation = createOperation();
  const [enabled, setEnabled] = createSignal(false);
  const [enrollment, setEnrollment] = createSignal<TotpEnrollment | null>(null);
  const [prepared, setPrepared] = createSignal<SetupTotpPrepared | null>(null);
  const [code, setCode] = createSignal("");
  const [acknowledged, setAcknowledged] = createSignal(false);
  const [copied, setCopied] = createSignal(false);
  let generation = 0;
  const reset = () => {
    generation += 1;
    const previous = enrollment();
    setEnabled(false);
    setEnrollment(null);
    setPrepared(null);
    setCode("");
    setAcknowledged(false);
    setCopied(false);
    operation.clearError();
    if (previous) void bridge.cancelSetupTotp({ enrollmentId: previous.enrollmentId });
  };
  onCleanup(reset);
  return {
    ...operation,
    enabled,
    enrollment,
    prepared,
    code,
    setCode,
    acknowledged,
    setAcknowledged,
    copied,
    reset,
    ready: () => !enabled() || Boolean(prepared() && prepared()!.expiresAt > Date.now() && acknowledged()),
    begin: () =>
      operation.runAction(async () => {
        const expected = ++generation;
        setEnabled(true);
        setEnrollment(null);
        setPrepared(null);
        setCode("");
        setAcknowledged(false);
        setCopied(false);
        const result = await unwrap(bridge.beginSetupTotp());
        if (expected !== generation) {
          await bridge.cancelSetupTotp({ enrollmentId: result.enrollmentId });
          return;
        }
        setEnrollment(result);
      }),
    confirm: () =>
      operation.runAction(async () => {
        const current = enrollment();
        if (!current) throw new ApplicationError("DB_TOTP_ENROLLMENT_EXPIRED");
        const expected = generation;
        const result = await unwrap(
          bridge.confirmSetupTotp({ enrollmentId: current.enrollmentId, code: code() })
        );
        if (generation !== expected) return;
        setPrepared(result);
        setCode("");
        setCopied(false);
      }),
    copy: (onCopied?: () => void) =>
      operation.runAction(async () => {
        const current = enrollment();
        if (!current) return;
        const expected = generation;
        await unwrap(bridge.copyTotpSecret({ enrollmentId: current.enrollmentId }));
        if (generation === expected) {
          setCopied(true);
          onCopied?.();
        }
      })
  };
}
