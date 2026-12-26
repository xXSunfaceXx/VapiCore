export function TotpCodeInput(props: {
  name: string;
  value: string;
  onInput: (value: string) => void;
  allowRecovery?: boolean;
}) {
  const recovery = () => Boolean(props.allowRecovery && props.value.length > 6);
  const columns = () => (recovery() ? Math.min(props.value.length, 40) : 6);
  return (
    <input
      class="authentication-code"
      data-recovery={recovery()}
      name={props.name}
      autocomplete="one-time-code"
      placeholder="000000"
      inputmode={props.allowRecovery ? undefined : "numeric"}
      pattern={props.allowRecovery ? undefined : "[0-9]{6}"}
      maxLength={props.allowRecovery ? 80 : 6}
      size={columns()}
      spellcheck={false}
      autocapitalize="off"
      required
      style={{ "--authentication-code-length": `${columns()}ch` }}
      value={props.value}
      onInput={(event) => props.onInput(event.currentTarget.value)}
    />
  );
}
