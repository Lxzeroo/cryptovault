import { EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";

export default function PassphraseInput({ id, visible, onVisibilityChange, ...inputProps }) {
  const action = visible ? "Hide" : "Show";
  const Icon = visible ? EyeSlashIcon : EyeIcon;

  return (
    <div className="passphrase-input">
      <input {...inputProps} id={id} type={visible ? "text" : "password"}
        spellCheck={false} autoCapitalize="none" autoCorrect="off" />
      <button type="button" className="secondary passphrase-toggle" aria-controls={id}
        aria-label={action + " passphrase"} disabled={inputProps.disabled}
        onClick={() => onVisibilityChange(!visible)}>
        <Icon size={17} aria-hidden="true" /> {action}
      </button>
    </div>
  );
}
