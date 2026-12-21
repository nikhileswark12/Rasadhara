import React from "react";
import type { WipeDirection } from "../hooks/useTheme";

interface FlavourWipeOverlayProps {
  direction: WipeDirection;
}

/**
 * Synchronized "Flow of Flavours" multi-ribbon crest rendered only during active
 * View Transitions (`viewTransitionName: "flavour-wave"`).
 * Self-animates via CSS keyframes and settles to opacity: 0 + visibility: hidden
 * at 1150ms (100ms before the 1250ms root wipe finishes) to eliminate any 1-frame flash.
 */
export const FlavourWipeOverlay: React.FC<FlavourWipeOverlayProps> = ({ direction }) => {
  const isReverse = direction === "to-light";

  return (
    <div
      aria-hidden="true"
      style={{ viewTransitionName: "flavour-wave" }}
      className={`pointer-events-none fixed inset-0 z-[9999] overflow-hidden ${isReverse ? "flavour-wave-to-light" : "flavour-wave-to-dark"
        }`}
    >
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className={`h-full w-full ${isReverse ? "-scale-x-100" : ""}`}
      >
        <defs>
          <filter id="rasadhara-flavour-glow" x="-40%" y="-10%" width="180%" height="120%">
            <feGaussianBlur stdDeviation="12" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <linearGradient id="ribbon-spice" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FC8019" stopOpacity="0.18" />
            <stop offset="30%" stopColor="#FC8019" stopOpacity="0.92" />
            <stop offset="70%" stopColor="#FC8019" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#FC8019" stopOpacity="0.2" />
          </linearGradient>

          <linearGradient id="ribbon-saffron" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFB020" stopOpacity="0.18" />
            <stop offset="35%" stopColor="#FFB020" stopOpacity="0.88" />
            <stop offset="68%" stopColor="#FFB020" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#FFB020" stopOpacity="0.18" />
          </linearGradient>

          <linearGradient id="ribbon-herb" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1BA672" stopOpacity="0.16" />
            <stop offset="35%" stopColor="#1BA672" stopOpacity="0.85" />
            <stop offset="70%" stopColor="#1BA672" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#1BA672" stopOpacity="0.18" />
          </linearGradient>
        </defs>

        {/* Soft ambient flavour wash trailing behind the crest */}
        <path
          d="M525,-40 C430,150 590,320 460,500 C370,640 600,820 495,1040 L635,1040 C695,820 510,640 595,500 C690,320 540,150 615,-40 Z"
          fill="#FC8019"
          fillOpacity="0.12"
          filter="url(#rasadhara-flavour-glow)"
        />

        {/* Ribbon 1: Swiggy Spice Orange (#FC8019) */}
        <path
          d="M520,-30 C425,160 585,330 455,505 C365,645 590,825 495,1030"
          fill="none"
          stroke="url(#ribbon-spice)"
          strokeWidth="22"
          strokeLinecap="round"
          filter="url(#rasadhara-flavour-glow)"
        />

        {/* Ribbon 2: Warm Saffron Gold (#FFB020) */}
        <path
          d="M548,-30 C470,155 615,325 488,500 C395,645 612,820 525,1030"
          fill="none"
          stroke="url(#ribbon-saffron)"
          strokeWidth="15"
          strokeLinecap="round"
          filter="url(#rasadhara-flavour-glow)"
        />

        {/* Ribbon 3: Fresh Herb Emerald (#1BA672) */}
        <path
          d="M572,-30 C508,165 642,335 516,505 C430,645 640,830 554,1030"
          fill="none"
          stroke="url(#ribbon-herb)"
          strokeWidth="12"
          strokeLinecap="round"
          filter="url(#rasadhara-flavour-glow)"
        />

        {/* Subtle glowing aroma / flavour droplet particles trailing the crest */}
        <g filter="url(#rasadhara-flavour-glow)">
          <circle cx="585" cy="145" r="7" fill="#FC8019" fillOpacity="0.82" />
          <circle cx="622" cy="215" r="4.5" fill="#FFB020" fillOpacity="0.8" />
          <circle cx="555" cy="360" r="6" fill="#1BA672" fillOpacity="0.78" />
          <circle cx="595" cy="445" r="8" fill="#FFB020" fillOpacity="0.85" />
          <circle cx="535" cy="590" r="5" fill="#FC8019" fillOpacity="0.78" />
          <circle cx="605" cy="695" r="7" fill="#1BA672" fillOpacity="0.8" />
          <circle cx="565" cy="835" r="6" fill="#FFB020" fillOpacity="0.82" />
          <circle cx="620" cy="910" r="4.5" fill="#FC8019" fillOpacity="0.75" />
        </g>
      </svg>
    </div>
  );
};
