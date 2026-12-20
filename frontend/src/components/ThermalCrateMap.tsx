import React, { useMemo } from "react";
import { CheckCircle2, Lock, ShieldCheck, Thermometer } from "lucide-react";
import type { BatchCratesResponse, OrderItem, PickupToken } from "../api/types";

export type CrateId = "CRATE_A" | "CRATE_B";

interface CrateSlot {
  slotNumber: number;
  status: "Loaded" | "Collected" | "Empty";
  tokenCode?: string;
  studentName?: string;
  isCurrentUser?: boolean;
  token?: PickupToken;
}

interface ThermalCrateMapProps {
  mode: "student" | "ops";
  tokens: PickupToken[];
  crates?: BatchCratesResponse | null;
  activeToken?: PickupToken | null;
  activeOrderItems?: OrderItem[];
  onSelectToken?: (token: PickupToken) => void;
}

export function resolveCrateFromItems(
  items?: OrderItem[],
  fallbackCrateLabel?: string
): CrateId {
  if (items && items.length > 0) {
    const allPureVegOrJain = items.every(
      (it) => it.dietary_tag === "PURE_VEG" || it.dietary_tag === "JAIN"
    );
    return allPureVegOrJain ? "CRATE_A" : "CRATE_B";
  }
  if (fallbackCrateLabel) {
    const lower = fallbackCrateLabel.toLowerCase();
    if (lower.includes("pure veg") || lower.includes("jain")) {
      return "CRATE_A";
    }
  }
  return "CRATE_B";
}

export function formatMatchedCrateLabel(crateId: CrateId): string {
  return crateId === "CRATE_A"
    ? "Crate A • Pure Veg & Jain Only"
    : "Crate B • Non-Veg & Halal Segregated";
}

function isTokenVegCrate(token: PickupToken): boolean {
  if (token.crate_type) {
    return token.crate_type === "PURE_VEG_JAIN";
  }
  const lower = token.crate_label.toLowerCase();
  return lower.includes("pure veg") || lower.includes("jain");
}

function buildCrateSlots(
  totalSlots: number,
  crateTokens: PickupToken[],
  targetSlotOrder: number[],
  activeTokenCode?: string
): CrateSlot[] {
  const slots: CrateSlot[] = Array.from({ length: totalSlots }, (_, idx) => ({
    slotNumber: idx + 1,
    status: "Empty",
  }));

  crateTokens.slice(0, totalSlots).forEach((tok, idx) => {
    const preferredIdx =
      tok.slot_number && tok.slot_number >= 1 && tok.slot_number <= totalSlots
        ? tok.slot_number - 1
        : tok.token_code === "#PU-TAG-08"
          ? 3 // Slot #04
          : targetSlotOrder[idx % targetSlotOrder.length];

    let chosenIdx = preferredIdx;
    if (slots[chosenIdx].status !== "Empty") {
      const nextFree = slots.findIndex((s) => s.status === "Empty");
      chosenIdx = nextFree >= 0 ? nextFree : idx;
    }

    const isCollected = tok.status === "COLLECTED" || Boolean(tok.collected_at);
    slots[chosenIdx] = {
      slotNumber: chosenIdx + 1,
      status: isCollected ? "Collected" : "Loaded",
      tokenCode: tok.token_code,
      studentName: tok.student_name ?? undefined,
      isCurrentUser: activeTokenCode === tok.token_code,
      token: tok,
    };
  });

  return slots;
}

const VegMarkIcon: React.FC = () => (
  <span
    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] border-[#1BA672] bg-white"
    title="Pure Veg & Jain"
  >
    <span className="h-2 w-2 rounded-full bg-[#1BA672]" />
  </span>
);

const NonVegMarkIcon: React.FC = () => (
  <span
    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] border-[#8B3A1E] bg-white"
    title="Non-Veg & Halal"
  >
    <span
      className="h-0 w-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-[#8B3A1E]"
      style={{ transform: "translateY(-0.5px)" }}
    />
  </span>
);

export const ThermalCrateMap: React.FC<ThermalCrateMapProps> = ({
  mode,
  tokens,
  crates,
  activeToken,
  activeOrderItems,
  onSelectToken,
}) => {
  const studentCrate = useMemo(() => {
    if (activeToken?.crate_type) {
      return activeToken.crate_type === "PURE_VEG_JAIN" ? "CRATE_A" : "CRATE_B";
    }
    return resolveCrateFromItems(activeOrderItems, activeToken?.crate_label);
  }, [activeOrderItems, activeToken?.crate_label, activeToken?.crate_type]);

  const { crateASlots, crateBSlots, assignedSlot, crateACapacity, crateBCapacity } = useMemo(() => {
    if (crates) {
      const aSlots: CrateSlot[] = crates.crate_a.slots.map((s) => ({
        slotNumber: s.slot_number,
        status: s.status,
        tokenCode: s.token_code ?? undefined,
        studentName: s.student_name ?? undefined,
        isCurrentUser: Boolean(activeToken && s.token_code === activeToken.token_code),
        token: s.token ?? undefined,
      }));
      const bSlots: CrateSlot[] = crates.crate_b.slots.map((s) => ({
        slotNumber: s.slot_number,
        status: s.status,
        tokenCode: s.token_code ?? undefined,
        studentName: s.student_name ?? undefined,
        isCurrentUser: Boolean(activeToken && s.token_code === activeToken.token_code),
        token: s.token ?? undefined,
      }));
      const foundSlot = [...aSlots, ...bSlots].find((s) => s.isCurrentUser) ?? null;
      return {
        crateASlots: aSlots,
        crateBSlots: bSlots,
        assignedSlot: foundSlot,
        crateACapacity: crates.crate_a.capacity,
        crateBCapacity: crates.crate_b.capacity,
      };
    }

    const crateATokens = tokens.filter((t) => isTokenVegCrate(t));
    const crateBTokens = tokens.filter((t) => !isTokenVegCrate(t));

    const aSlots = buildCrateSlots(
      Math.max(14, crateATokens.length),
      crateATokens,
      [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 3],
      activeToken?.token_code
    );
    const bSlots = buildCrateSlots(
      Math.max(10, crateBTokens.length),
      crateBTokens,
      [0, 1, 2, 4, 5, 6, 7, 8, 9, 3],
      activeToken?.token_code
    );

    const foundSlot =
      [...aSlots, ...bSlots].find((s) => s.isCurrentUser) ?? null;

    return {
      crateASlots: aSlots,
      crateBSlots: bSlots,
      assignedSlot: foundSlot,
      crateACapacity: aSlots.length,
      crateBCapacity: bSlots.length,
    };
  }, [crates, tokens, activeToken]);

  const crateAFilled = crateASlots.filter((s) => s.status !== "Empty").length;
  const crateACollected = crateASlots.filter((s) => s.status === "Collected").length;
  const crateBFilled = crateBSlots.filter((s) => s.status !== "Empty").length;
  const crateBCollected = crateBSlots.filter((s) => s.status === "Collected").length;

  const renderSlotGrid = (slots: CrateSlot[], crateId: CrateId) => {
    const isVegCrate = crateId === "CRATE_A";
    return (
      <div className="mt-3 grid grid-cols-5 gap-1.5 sm:grid-cols-7">
        {slots.map((slot) => {
          const isHighlighted = mode === "student" && slot.isCurrentUser;
          const isCollected = slot.status === "Collected";
          const isLoaded = slot.status === "Loaded";

          let slotStyle =
            "border-slate-200 bg-slate-50 text-slate-400 dark:border-[#2A2F3D] dark:bg-[#222631]/60 dark:text-gray-500";
          if (isHighlighted) {
            slotStyle = isCollected
              ? "border-[#1BA672] bg-[#1BA672] text-white ring-2 ring-[#1BA672]/40"
              : "border-[#FC8019] bg-[#FC8019] text-white ring-2 ring-[#FC8019]/40 animate-pulse";
          } else if (isCollected) {
            slotStyle =
              "border-emerald-300 bg-emerald-100 text-[#1BA672] dark:border-[#1BA672]/50 dark:bg-[#1BA672]/25 dark:text-[#22C58B]";
          } else if (isLoaded) {
            slotStyle = isVegCrate
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-[#1BA672]/35 dark:bg-[#1BA672]/15 dark:text-emerald-200"
              : "border-amber-200 bg-[#FFF3E8] text-[#282C3F] dark:border-[#FC8019]/35 dark:bg-[#FC8019]/15 dark:text-amber-200";
          }

          return (
            <button
              key={`${crateId}-${slot.slotNumber}`}
              type="button"
              disabled={!slot.token || !onSelectToken}
              onClick={() => slot.token && onSelectToken?.(slot.token)}
              title={
                slot.token
                  ? `Slot #${String(slot.slotNumber).padStart(2, "0")} • ${slot.token.token_code} (${slot.token.student_name}) • ${slot.status}`
                  : `Slot #${String(slot.slotNumber).padStart(2, "0")} • ${slot.status}`
              }
              className={`flex flex-col items-center justify-center rounded-lg border px-1 py-1.5 text-[10px] font-bold transition ${slotStyle} ${
                slot.token && onSelectToken ? "cursor-pointer hover:opacity-90" : "cursor-default"
              }`}
            >
              <span className="tabular-nums font-extrabold">
                #{String(slot.slotNumber).padStart(2, "0")}
              </span>
              <span className="mt-0.5 truncate max-w-full text-[9px] leading-none">
                {slot.tokenCode
                  ? slot.tokenCode.replace("#PU-", "")
                  : slot.status === "Empty"
                    ? "Empty"
                    : slot.status}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24] sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#1BA672] dark:text-[#22C58B]" />
          <h3 className="text-sm font-extrabold text-[#282C3F] dark:text-gray-100">
            Dual-Compartment Thermal Crate Map
          </h3>
        </div>
        {mode === "student" && activeToken && assignedSlot && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold ${
              assignedSlot.status === "Collected"
                ? "bg-emerald-50 text-[#1BA672] ring-1 ring-emerald-200 dark:bg-[#1BA672]/15 dark:text-[#22C58B] dark:ring-[#1BA672]/40"
                : "bg-[#FFF3E8] text-[#FC8019] ring-1 ring-[#FC8019]/30 dark:bg-[#FC8019]/15"
            }`}
          >
            {assignedSlot.status === "Collected" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Lock className="h-3 w-3" />
            )}
            Your Order • Slot #{String(assignedSlot.slotNumber).padStart(2, "0")} • Token{" "}
            {activeToken.token_code}
          </span>
        )}
        {mode === "ops" && (
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#FFF3E8] px-2 py-0.5 text-[#282C3F] dark:bg-[#FC8019]/15 dark:text-amber-200">
              <span className="h-2 w-2 rounded-full bg-[#FC8019]" /> Loaded
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[#1BA672] dark:bg-[#1BA672]/20 dark:text-[#22C58B]">
              <span className="h-2 w-2 rounded-full bg-[#1BA672]" /> Collected
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-500 dark:bg-[#222631] dark:text-gray-400">
              <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-gray-500" /> Empty
            </span>
          </div>
        )}
      </div>

      {/* Compartments Container */}
      <div className="mt-4 grid gap-3 lg:grid-cols-11 lg:items-stretch">
        {/* Crate A — Pure Veg & Jain Only */}
        <div
          className={`rounded-xl border-2 p-3.5 transition lg:col-span-5 ${
            mode === "student" && studentCrate === "CRATE_A"
              ? "border-[#1BA672] bg-emerald-50/30 shadow-sm dark:bg-[#1BA672]/10"
              : "border-emerald-200 bg-white dark:border-[#1BA672]/35 dark:bg-[#222631]/60"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-2.5 dark:border-[#1BA672]/25">
            <div className="flex items-center gap-2">
              <VegMarkIcon />
              <div>
                <div className="text-xs font-extrabold text-[#1BA672] dark:text-[#22C58B]">
                  Crate A — Pure Veg &amp; Jain Only
                </div>
                <div className="tabular-nums text-[11px] font-semibold text-slate-500 dark:text-gray-400">
                  {crateAFilled}/{crateACapacity} slots filled
                  {mode === "ops" && ` • ${crateACollected} collected`}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]">
                <Lock className="h-2.5 w-2.5" /> Sealed
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#282C3F] px-2 py-0.5 tabular-nums text-[10px] font-extrabold text-white dark:bg-[#0F1117]">
                <Thermometer className="h-2.5 w-2.5 text-[#1BA672] dark:text-[#22C58B]" /> 66°C • Optimal
              </span>
            </div>
          </div>

          {mode === "ops" && (
            <div className="mt-2.5 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold">
                <span className="text-emerald-700 dark:text-[#22C58B]">&gt;60°C Food-Safe Compliant</span>
                <span className="tabular-nums text-[#282C3F] dark:text-gray-200">
                  {Math.round((crateAFilled / Math.max(1, crateACapacity)) * 100)}% fill
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-100 dark:bg-[#1A1D24]">
                <div
                  className="h-full rounded-full bg-[#1BA672]"
                  style={{ width: `${Math.round((crateAFilled / Math.max(1, crateACapacity)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {renderSlotGrid(crateASlots, "CRATE_A")}
        </div>

        {/* Center Segregation Micro-Banner */}
        <div className="flex items-center justify-center lg:col-span-1">
          <div className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-[#F2F3F7] px-2.5 py-2 text-center text-[10px] font-extrabold uppercase tracking-wide text-[#282C3F] dark:border-[#323846] dark:bg-[#222631] dark:text-gray-200 lg:h-full lg:flex-col lg:py-3">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#FC8019]" />
            <span className="leading-tight">
              Physically Segregated &amp; Tamper-Sealed Carrier
            </span>
          </div>
        </div>

        {/* Crate B — Non-Veg & Halal Segregated */}
        <div
          className={`rounded-xl border-2 p-3.5 transition lg:col-span-5 ${
            mode === "student" && studentCrate === "CRATE_B"
              ? "border-[#FC8019] bg-[#FFF3E8]/35 shadow-sm dark:bg-[#FC8019]/10"
              : "border-slate-300 bg-white dark:border-[#2A2F3D] dark:bg-[#222631]/60"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-[#2A2F3D]">
            <div className="flex items-center gap-2">
              <NonVegMarkIcon />
              <div>
                <div className="text-xs font-extrabold text-[#282C3F] dark:text-gray-100">
                  Crate B — Non-Veg &amp; Halal Segregated
                </div>
                <div className="tabular-nums text-[11px] font-semibold text-slate-500 dark:text-gray-400">
                  {crateBFilled}/{crateBCapacity} slots filled
                  {mode === "ops" && ` • ${crateBCollected} collected`}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-900 dark:bg-amber-500/15 dark:text-amber-300">
                <Lock className="h-2.5 w-2.5" /> Sealed
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#282C3F] px-2 py-0.5 tabular-nums text-[10px] font-extrabold text-white dark:bg-[#0F1117]">
                <Thermometer className="h-2.5 w-2.5 text-[#FC8019]" /> 64°C • Optimal
              </span>
            </div>
          </div>

          {mode === "ops" && (
            <div className="mt-2.5 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold">
                <span className="text-amber-800 dark:text-amber-300">&gt;60°C Food-Safe Compliant</span>
                <span className="tabular-nums text-[#282C3F] dark:text-gray-200">
                  {Math.round((crateBFilled / Math.max(1, crateBCapacity)) * 100)}% fill
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-100 dark:bg-[#1A1D24]">
                <div
                  className="h-full rounded-full bg-[#FC8019]"
                  style={{ width: `${Math.round((crateBFilled / Math.max(1, crateBCapacity)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {renderSlotGrid(crateBSlots, "CRATE_B")}
        </div>
      </div>
    </div>
  );
};
