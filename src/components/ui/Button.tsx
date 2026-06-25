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
        variant === "primary" && "bg-gradient-to-br from-primary to-indigo-600 text-primary-foreground shadow-primary-glow hover:from-indigo-500 hover:to-indigo-700",
        variant === "secondary" && "bg-white/70 border border-white/80 text-foreground hover:bg-white shadow-sm backdrop-blur-sm",
        variant === "danger" && "bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-sm",
        variant === "ghost" && "bg-transparent text-muted-foreground hover:text-foreground hover:bg-white/60",
        variant === "outline" && "border border-white/70 bg-white/40 text-foreground hover:bg-white/70 backdrop-blur-sm",
        className
      )}
      {...props}
    />
  );
}
