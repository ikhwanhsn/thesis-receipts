import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "outline" };

export function Button({ variant = "default", className, type = "button", ...props }: Props) {
  return (
    <button
      type={type}
      className={cn(
        "h-9 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
        variant === "default" ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90" : "border-border hover:bg-muted",
        className,
      )}
      {...props}
    />
  );
}
