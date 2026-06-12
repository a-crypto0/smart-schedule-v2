// src/components/ui/Button.tsx
import { clsx } from "clsx";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "ghost" | "outline";
  size?: "sm" | "md" | "lg" | "icon";
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center rounded-lg font-medium transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50 disabled:pointer-events-none",
        size === "sm" && "px-3 py-1.5 text-sm gap-1.5",
        size === "md" && "px-4 py-2 text-sm gap-2",
        size === "lg" && "h-11 px-5 text-base gap-2",
        size === "icon" && "w-8 h-8 p-0",
        variant === "primary" && "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm",
        variant === "secondary" && "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        variant === "danger" && "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        variant === "ghost" && "bg-transparent text-muted-foreground hover:text-foreground hover:bg-muted",
        variant === "outline" && "border border-border bg-transparent text-foreground hover:bg-muted",
        className
      )}
      {...props}
    />
  );
}
