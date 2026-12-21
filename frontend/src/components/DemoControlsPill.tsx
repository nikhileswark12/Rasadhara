import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  SlidersHorizontal,
  Truck,
  Users,
} from "lucide-react";
import { api } from "../api/client";
import { SwiggyMcpBadge } from "./SwiggyMcpBadge";

interface DemoControlsPillProps {
  activeBatchId: number | null;
  hasFloatingCartBar: boolean;
  onTriggerToast: (title: string, subtitle: string, tone?: "emerald" | "orange") => void;
  onClearCart: () => void;
  onSelectBatch: (batchId: number) => void;
}

const RIDER_STAGE_LABELS: Record<number, string> = {
  0: "Batch Locked",
  1: "Packed in Segregated Crate",
  2: "En Route (Ajwa–Waghodia)",
  3: "Arrived at Tagore Bhawan Pod",
};

export const DemoControlsPill: React.FC<DemoControlsPillProps> = ({
  activeBatchId,
  hasFloatingCartBar,
  onTriggerToast,
  onClearCart,
  onSelectBatch,
}) => {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const batchId = activeBatchId ?? 1;

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["batches"] });
    queryClient.invalidateQueries({ queryKey: ["batch-detail"] });
    queryClient.invalidateQueries({ queryKey: ["pickup"] });
    queryClient.invalidateQueries({ queryKey: ["batch-crates"] });
    queryClient.invalidateQueries({ queryKey: ["ops-overview"] });
  };

  const fill20Mutation = useMutation({
    mutationFn: () => api.demoFillBatchTo20(batchId),
    onSuccess: (updated) => {
      invalidateAll();
      onTriggerToast(
        "Dev (Tagore Bhawan, Room 312) just joined — ₹15 delivery unlocked for everyone!",
        `${updated.restaurant_name} hit ${updated.current_orders}/${updated.target_orders} orders.`,
        "emerald"
      );
    },
  });

  const underfillMutation = useMutation({
    mutationFn: () => api.demoTriggerUnderfill(batchId),
    onSuccess: (updated) => {
      invalidateAll();
      onTriggerToast(
        `Under-fill triggered on #${updated.id} (${updated.current_orders}/${updated.min_orders} min)`,
        "Open Pod Cart → Under-Fill Batch Fallback to test Extend 10m / Merge / Cancel.",
        "orange"
      );
    },
  });

  const advanceStageMutation = useMutation({
    mutationFn: () => api.demoAdvanceRider(batchId),
    onSuccess: (updated) => {
      invalidateAll();
      const label = RIDER_STAGE_LABELS[updated.rider_stage ?? 0] ?? updated.status;
      onTriggerToast(
        `Rider stage → ${label}`,
        `Batch #${updated.id} (${updated.restaurant_name}) timeline updated.`,
        "emerald"
      );
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => api.demoResetState(),
    onSuccess: () => {
      onClearCart();
      onSelectBatch(1);
      invalidateAll();
      onTriggerToast(
        "Demo state reset to Parul University baseline",
        "Tagore Bhawan Dinner Run restored to 14/20 orders & #PU-TAG-08 ready.",
        "orange"
      );
    },
  });

  const isBusy =
    fill20Mutation.isPending ||
    underfillMutation.isPending ||
    advanceStageMutation.isPending ||
    resetMutation.isPending;

  return (
    <div
      className={`fixed left-4 z-50 transition-all ${
        hasFloatingCartBar ? "bottom-24 sm:bottom-20" : "bottom-4"
      }`}
    >
      {open && (
        <div className="mb-2 w-72 rounded-2xl border border-slate-700 bg-[#282C3F] p-3.5 text-white shadow-2xl">
          <div className="mb-2.5 flex items-center justify-between border-b border-slate-700 pb-2">
            <span className="text-xs font-extrabold tracking-wide text-[#FC8019]">
              Demo Controls (Batch #{batchId})
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md px-1.5 py-0.5 text-[11px] font-bold text-slate-300 hover:bg-slate-700 hover:text-white"
            >
              Hide
            </button>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => fill20Mutation.mutate()}
              className="flex w-full items-center gap-2 rounded-xl bg-[#1BA672] px-3 py-2 text-left text-xs font-extrabold text-white transition hover:opacity-95 disabled:opacity-50"
            >
              <Users className="h-3.5 w-3.5 shrink-0" />
              Fill Batch to 20/20
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => underfillMutation.mutate()}
              className="flex w-full items-center gap-2 rounded-xl bg-amber-500/20 px-3 py-2 text-left text-xs font-bold text-amber-200 ring-1 ring-amber-400/30 transition hover:bg-amber-500/30 disabled:opacity-50"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              Trigger Under-Fill (&lt;12)
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => advanceStageMutation.mutate()}
              className="flex w-full items-center gap-2 rounded-xl bg-slate-700/80 px-3 py-2 text-left text-xs font-bold text-white transition hover:bg-slate-700 disabled:opacity-50"
            >
              <Truck className="h-3.5 w-3.5 shrink-0 text-[#FC8019]" />
              Advance Rider Stage
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => resetMutation.mutate()}
              className="flex w-full items-center gap-2 rounded-xl bg-slate-800 px-3 py-2 text-left text-xs font-bold text-slate-300 transition hover:bg-slate-700 hover:text-white disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              Reset Demo State
            </button>
          </div>

          <div className="mt-2.5 border-t border-slate-700 pt-2.5">
            <SwiggyMcpBadge variant="dark" compact />
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-[#282C3F] px-3.5 py-2 text-xs font-extrabold text-white shadow-lg transition hover:bg-slate-800 dark:border-[#323846] dark:bg-[#1A1D24] dark:shadow-black/50 dark:hover:bg-[#222631]"
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-[#FC8019]" />
        <span>Demo Controls</span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
        )}
      </button>
    </div>
  );
};
