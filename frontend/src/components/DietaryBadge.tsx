import React from "react";
import type { DietaryTag } from "../api/types";

interface DietaryMarkProps {
  tag: DietaryTag;
  showLabel?: boolean;
}

export const DietaryMark: React.FC<DietaryMarkProps> = ({ tag, showLabel = true }) => {
  const isVeg = tag === "PURE_VEG" || tag === "JAIN";
  const labelMap: Record<DietaryTag, string> = {
    PURE_VEG: "Pure Veg",
    JAIN: "Jain",
    NON_VEG: "Non-Veg",
    HALAL: "Halal",
    NORTH_EAST: "North-East",
  };

  const pillColors: Record<DietaryTag, string> = {
    PURE_VEG:
      "bg-emerald-50 text-[#1BA672] border-emerald-200 dark:bg-[#1BA672]/15 dark:text-[#22C58B] dark:border-[#1BA672]/30",
    JAIN:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-[#1BA672]/15 dark:text-[#22C58B] dark:border-[#1BA672]/30",
    NON_VEG:
      "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    HALAL:
      "bg-orange-50 text-orange-800 border-orange-200 dark:bg-[#FC8019]/15 dark:text-[#FC8019] dark:border-[#FC8019]/30",
    NORTH_EAST:
      "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30",
  };

  return (
    <span className="inline-flex items-center gap-1.5">
      {/* Authentic Indian FSSAI Veg (green dot-in-square) & Non-Veg (brown triangle-in-square) */}
      {isVeg ? (
        <span
          className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] border-[1.5px] border-[#1BA672] bg-white"
          title={labelMap[tag]}
        >
          <span className="h-2 w-2 rounded-full bg-[#1BA672]" />
        </span>
      ) : (
        <span
          className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] border-[1.5px] border-[#8B3A1E] bg-white"
          title={labelMap[tag]}
        >
          <span
            className="h-0 w-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-[#8B3A1E]"
            style={{ transform: "translateY(-0.5px)" }}
          />
        </span>
      )}
      {showLabel && (
        <span
          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${pillColors[tag]}`}
        >
          {labelMap[tag]}
        </span>
      )}
    </span>
  );
};
