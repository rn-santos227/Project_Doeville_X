type ButtonVariant = "primary" | "quiet" | "danger";

interface ButtonOptions {
  variant?: ButtonVariant;
  size?: "small" | "icon";
  disabled?: boolean;
  className?: string;
}

export function createButton({ variant, size, disabled = false, className }: ButtonOptions = {}) {
  const button = document.createElement("button");
  button.type = "button";
  button.disabled = disabled;
  button.className = ["ui-button", variant && `ui-button--${variant}`, size && `ui-button--${size}`, className]
    .filter(Boolean).join(" ");
  return button;
}
