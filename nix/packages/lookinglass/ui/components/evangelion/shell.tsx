import type { ReactNode } from "react";
import { EvaPostProvider, EvaThemeProvider, type EvaTheme } from "./theme";
import "./fonts.css";
import "./styles";

/**
 * EvaShell: the root every EVA-UI component sits in. It loads the fonts and
 * the base stylesheets, sets the theme tokens on .eu-shell, and tells the
 * components which theme is active. Wrap a page, a layout or one panel.
 *
 *   <EvaShell theme="original">…</EvaShell>   // or "modern", "mono"
 *
 * License: MIT
 */
export function EvaShell({
  theme = "original",
  mode,
  postProcessing = true,
  className,
  children,
}: {
  theme?: EvaTheme;
  /** fogbus theme only: "dark" switches to the brand's dark palette */
  mode?: "light" | "dark";
  postProcessing?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={"eva-root"}>
      <div
        className={className ? `eu-shell ${className}` : "eu-shell"}
        data-theme={theme === "original" ? "amber" : theme}
        data-fui={theme === "original" || theme === "fogbus" ? undefined : ""}
        data-mode={mode}
        data-halation={!postProcessing || theme === "mono" || theme === "fogbus" ? "off" : "on"}
      >
        <EvaThemeProvider value={theme}>
          <EvaPostProvider enabled={postProcessing}>{children}</EvaPostProvider>
        </EvaThemeProvider>
      </div>
    </div>
  );
}
