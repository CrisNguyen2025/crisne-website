import * as React from "react";
import type { ReactNode } from "react";

type ViewTransitionClassMap = Record<string, string>;
type ViewTransitionComponent = React.ComponentType<{
  enter?: ViewTransitionClassMap | string;
  exit?: ViewTransitionClassMap | string;
  default?: ViewTransitionClassMap | string;
  children?: ReactNode;
}>;

// Next.js 16 bundles React Canary with ViewTransition when experimental.viewTransition is enabled.
// In Vitest (react@19.2.4), ViewTransition is undefined, so we fall back cleanly to a Fragment.
const ReactViewTransition = (
  React as unknown as { ViewTransition?: ViewTransitionComponent }
).ViewTransition;

const DIRECTIONAL_CLASSES: ViewTransitionClassMap = {
  "nav-forward": "nav-forward",
  "nav-back": "nav-back",
  default: "none",
};

interface PageViewTransitionProps {
  children: ReactNode;
}

/**
 * Wraps route page content so <Link transitionTypes={NAV_FORWARD | NAV_BACK}>
 * runs GPU-only directional slide+fade transitions while untyped transitions
 * (e.g. ThemeToggle circle reveal, nuqs filter updates) stay untouched.
 */
export function PageViewTransition({ children }: PageViewTransitionProps) {
  if (!ReactViewTransition) {
    return <>{children}</>;
  }

  return (
    <ReactViewTransition
      enter={DIRECTIONAL_CLASSES}
      exit={DIRECTIONAL_CLASSES}
      default="none"
    >
      {children}
    </ReactViewTransition>
  );
}
