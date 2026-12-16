import { languageFlagRegion, type UiLanguageCode } from "../../shared/language";

export function LanguageOption(props: { code: UiLanguageCode; label: string }) {
  const flag = () =>
    new URL(
      `${import.meta.env.BASE_URL}ui-icons/language-flags/${languageFlagRegion(props.code)}.svg`,
      document.baseURI
    ).href;
  return (
    <option value={props.code}>
      <span class="language-option-label" style={{ "--language-flag": `url("${flag()}")` }}>
        {props.label}
      </span>
    </option>
  );
}
