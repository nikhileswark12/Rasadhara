import { useCallback, useEffect, useState } from "react";
import type React from "react";
import { flushSync } from "react-dom";

export type ThemeMode = "light" | "dark";
export type WipeDirection = "to-dark" | "to-light";

const STORAGE_KEY = "rasadhara-theme";
const WIPE_DURATION_MS = 1250;
const WIPE_EASING = "cubic-bezier(0.37, 0, 0.2, 1)";

function readInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // ignore storage failures
  }
  return "light";
}

let currentTheme: ThemeMode = readInitialTheme();
let activeWipeDirection: WipeDirection | null = null;
let isTransitioningLock = false;
let safetyCleanupTimer: ReturnType<typeof setTimeout> | null = null;

interface ThemeSnapshot {
  theme: ThemeMode;
  wipeDirection: WipeDirection | null;
}

const themeListeners = new Set<(snap: ThemeSnapshot) => void>();

function applyDomAndStorage(next: ThemeMode): void {
  currentTheme = next;
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", next === "dark");
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // ignore storage failures
  }
}

function notifyListeners(): void {
  const snap: ThemeSnapshot = {
    theme: currentTheme,
    wipeDirection: activeWipeDirection,
  };
  themeListeners.forEach((fn) => fn(snap));
}

function clearWipeOverlay(): void {
  if (safetyCleanupTimer) {
    clearTimeout(safetyCleanupTimer);
    safetyCleanupTimer = null;
  }
  if (typeof document !== "undefined") {
    document.documentElement.classList.remove("theme-transitioning");
  }
  activeWipeDirection = null;
  isTransitioningLock = false;
  notifyListeners();
}

export function useTheme() {
  const [snapshot, setSnapshot] = useState<ThemeSnapshot>({
    theme: currentTheme,
    wipeDirection: activeWipeDirection,
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", currentTheme === "dark");
    themeListeners.add(setSnapshot);
    return () => {
      themeListeners.delete(setSnapshot);
    };
  }, []);

  const toggleThemeWithWipe = useCallback(
    (_event?: React.MouseEvent<HTMLElement>) => {
      if (isTransitioningLock) return;

      const next: ThemeMode = currentTheme === "dark" ? "light" : "dark";
      const direction: WipeDirection = next === "dark" ? "to-dark" : "to-light";

      const prefersReduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const docWithVT = document as Document & {
        startViewTransition?: (cb: () => void) => {
          ready: Promise<void>;
          finished: Promise<void>;
        };
      };

      const commitInstant = () => {
        if (typeof document !== "undefined") {
          document.documentElement.classList.remove("theme-transitioning");
        }
        activeWipeDirection = null;
        isTransitioningLock = false;
        applyDomAndStorage(next);
        try {
          flushSync(() => {
            notifyListeners();
          });
        } catch {
          notifyListeners();
        }
      };

      if (typeof docWithVT.startViewTransition !== "function" || prefersReduced) {
        commitInstant();
        return;
      }

      isTransitioningLock = true;
      // Freeze CSS transitions BEFORE startViewTransition captures snapshots
      document.documentElement.classList.add("theme-transitioning");

      try {
        const transition = docWithVT.startViewTransition(() => {
          activeWipeDirection = direction;
          applyDomAndStorage(next);
          try {
            flushSync(() => {
              notifyListeners();
            });
          } catch {
            notifyListeners();
          }
        });

        safetyCleanupTimer = setTimeout(() => {
          clearWipeOverlay();
        }, WIPE_DURATION_MS + 250);

        transition.ready
          .then(() => {
            // Start completely outside viewport (115% / -15%) and cover (-15% to 115%) with matching 9 vertices
            const rootClipFrames =
              direction === "to-dark"
                ? [
                    "polygon(125% 0%, 116% 16%, 128% 33%, 115% 50%, 127% 67%, 116% 84%, 125% 100%, 135% 100%, 135% 0%)",
                    "polygon(54% 0%, 42% 16%, 58% 33%, 44% 50%, 60% 67%, 45% 84%, 52% 100%, 135% 100%, 135% 0%)",
                    "polygon(-18% 0%, -24% 16%, -15% 33%, -24% 50%, -15% 67%, -22% 84%, -18% 100%, 135% 100%, 135% 0%)",
                  ]
                : [
                    "polygon(-35% 0%, -35% 100%, -25% 100%, -16% 84%, -28% 67%, -15% 50%, -27% 33%, -16% 16%, -25% 0%)",
                    "polygon(-35% 0%, -35% 100%, 48% 100%, 56% 84%, 40% 67%, 56% 50%, 42% 33%, 58% 16%, 46% 0%)",
                    "polygon(-35% 0%, -35% 100%, 118% 100%, 124% 84%, 115% 67%, 124% 50%, 115% 33%, 122% 16%, 118% 0%)",
                  ];

            document.documentElement.animate(
              { clipPath: rootClipFrames },
              {
                duration: WIPE_DURATION_MS,
                easing: WIPE_EASING,
                fill: "both",
                pseudoElement: "::view-transition-new(root)",
              }
            );
          })
          .catch(() => {
            // Theme is already applied
          });

        transition.finished.finally(() => {
          clearWipeOverlay();
        });
      } catch {
        commitInstant();
      }
    },
    []
  );

  return {
    theme: snapshot.theme,
    isDark: snapshot.theme === "dark",
    wipeDirection: snapshot.wipeDirection,
    toggleTheme: toggleThemeWithWipe,
    toggleThemeWithWipe,
  };
}
