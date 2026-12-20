"use client";

import { useTheme } from "next-themes";
import { Toaster } from "sonner";

/** Sonner toaster that follows the active light/dark theme. */
export function AppToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      theme={resolvedTheme === "light" ? "light" : "dark"}
      position="top-right"
      richColors
    />
  );
}
