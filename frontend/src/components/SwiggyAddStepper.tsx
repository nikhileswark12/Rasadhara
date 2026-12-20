import React from "react";
import { Minus, Plus } from "lucide-react";

interface SwiggyAddStepperProps {
  quantity: number;
  onAdd: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
  disabled?: boolean;
}

export const SwiggyAddStepper: React.FC<SwiggyAddStepperProps> = ({
  quantity,
  onAdd,
  onIncrement,
  onDecrement,
  disabled = false,
}) => {
  if (quantity <= 0) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onAdd();
        }}
        className="inline-flex h-9 min-w-[84px] items-center justify-center rounded-lg border border-gray-200 bg-white px-4 text-xs font-extrabold uppercase tracking-wide text-[#1BA672] shadow-sm transition hover:border-[#1BA672]/40 hover:bg-emerald-50/40 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 dark:border-[#323846] dark:bg-[#222631] dark:text-[#22C58B] dark:hover:border-[#22C58B]/50 dark:hover:bg-[#1BA672]/15"
      >
        ADD
      </button>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="inline-flex h-9 min-w-[84px] items-center justify-between rounded-lg border border-[#1BA672]/40 bg-white px-1.5 text-xs font-extrabold text-[#1BA672] shadow-sm dark:border-[#22C58B]/40 dark:bg-[#222631] dark:text-[#22C58B]"
    >
      <button
        type="button"
        aria-label="Decrease quantity"
        onClick={onDecrement}
        className="flex h-6 w-6 items-center justify-center rounded-md text-[#1BA672] transition hover:bg-emerald-50 dark:text-[#22C58B] dark:hover:bg-[#1BA672]/20"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="tabular-nums px-1.5 text-xs font-extrabold text-[#1BA672] dark:text-[#22C58B]">
        {quantity}
      </span>
      <button
        type="button"
        aria-label="Increase quantity"
        disabled={disabled}
        onClick={onIncrement}
        className="flex h-6 w-6 items-center justify-center rounded-md text-[#1BA672] transition hover:bg-emerald-50 disabled:opacity-40 dark:text-[#22C58B] dark:hover:bg-[#1BA672]/20"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
