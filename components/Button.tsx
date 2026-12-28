import type { ComponentProps } from "react";
import { Icon, type IconName } from "./icons";
import styles from "./Button.module.css";

type ButtonProps = ComponentProps<"button"> & {
  look?: "main" | "secondary";
  size?: "normal" | "large";
  icon?: IconName;
};

export function Button({ look = "secondary", size = "normal", icon, className, children, ...rest }: ButtonProps) {
  return (
    <button type="button" className={[styles.button, styles[look], size === "large" && styles.large, className].filter(Boolean).join(" ")} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

type IconButtonProps = Omit<ComponentProps<"button">, "children"> & { icon: IconName; label: string };

/** A button with only an icon. The label is read aloud and shown on hover. */
export function IconButton({ icon, label, className, ...rest }: IconButtonProps) {
  return (
    <button type="button" aria-label={label} title={label} className={[styles.icon, className].filter(Boolean).join(" ")} {...rest}>
      <Icon name={icon} />
    </button>
  );
}
