import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Clock,
  Flame,
  MapPin,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import type {
  BatchSummary,
  CampusPod,
  DietaryTag,
  LocalCartItem,
  MCPTraceEntry,
} from "../../api/types";
import { DietaryMark } from "../../components/DietaryBadge";
import { SwiggyAddStepper } from "../../components/SwiggyAddStepper";
import { useBatchWebSocket } from "../../hooks/useBatchWebSocket";

interface CityRunsScreenProps {
  pods: CampusPod[];
  selectedPodCode: string;
  onSelectPod: (code: string) => void;
  activeBatchId: number | null;
  onSelectBatch: (batchId: number) => void;
  cartItems: LocalCartItem[];
  onAddToCart: (item: Omit<LocalCartItem, "quantity">) => void;
  onUpdateCartQty: (mcpItemId: string, batchId: number, delta: number) => void;
  onTriggerToast: (title: string, subtitle: string, tone?: "emerald" | "orange") => void;
  onSearchSwiggy?: (query: string) => void;
}

const RESTAURANT_CARD_META: Record<
  string,
  {
    rating: string;
    gradient: string;
    corridorTag: string;
    featuredItem: {
      mcp_item_id: string;
      item_name: string;
      unit_price_inr: number;
      dietary_tag: DietaryTag;
    };
  }
> = {
  "swiggy-vdr-kareems-01": {
    rating: "4.5",
    gradient: "from-amber-700 via-orange-600 to-rose-700",
    corridorTag: "Ajwa–Waghodia • Batch Ready",
    featuredItem: {
      mcp_item_id: "KB-CHK-DUM-01",
      item_name: "Murgh Dum Biryani Bowl",
      unit_price_inr: 149,
      dietary_tag: "HALAL",
    },
  },
  "swiggy-vdr-rajthali-02": {
    rating: "4.6",
    gradient: "from-emerald-700 via-teal-600 to-emerald-800",
    corridorTag: "Sayajigunj • Batch Ready",
    featuredItem: {
      mcp_item_id: "RT-JAIN-THL-01",
      item_name: "Sattvik Jain Mini Thali",
      unit_price_inr: 145,
      dietary_tag: "JAIN",
    },
  },
  "swiggy-vdr-himalayan-03": {
    rating: "4.4",
    gradient: "from-slate-700 via-indigo-700 to-slate-800",
    corridorTag: "Fatehgunj • Batch Ready",
    featuredItem: {
      mcp_item_id: "HM-CHK-THK-01",
      item_name: "Darjeeling Chicken Thukpa",
      unit_price_inr: 139,
      dietary_tag: "NORTH_EAST",
    },
  },
  "swiggy-vdr-cafefit-04": {
    rating: "4.7",
    gradient: "from-emerald-600 via-green-600 to-teal-700",
    corridorTag: "Ajwa Ring Rd • Batch Ready",
    featuredItem: {
      mcp_item_id: "CF-PER-CHK-01",
      item_name: "Peri-Peri Chicken Bowl (42g)",
      unit_price_inr: 159,
      dietary_tag: "NON_VEG",
    },
  },
  "swiggy-vdr-pizzadhaba-05": {
    rating: "4.3",
    gradient: "from-orange-600 via-red-600 to-amber-700",
    corridorTag: "Waghodia Rd • Express Run",
    featuredItem: {
      mcp_item_id: "PD-TND-PIZ-01",
      item_name: 'Tandoori Paneer 8" Pizza',
      unit_price_inr: 149,
      dietary_tag: "PURE_VEG",
    },
  },
};

function useCountdown(isoTarget: string): string {
  const [label, setLabel] = useState("18m 00s");

  useEffect(() => {
    const update = () => {
      const diffMs = new Date(isoTarget).getTime() - Date.now();
      if (diffMs <= 0) {
        setLabel("Cut-off reached");
        return;
      }
      const totalSec = Math.floor(diffMs / 1000);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      setLabel(`${mins}m ${String(secs).padStart(2, "0")}s`);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [isoTarget]);

  return label;
}

const RunCountdownBadge: React.FC<{ slot: string; cutoffAt: string }> = ({ slot, cutoffAt }) => {
  const countdown = useCountdown(cutoffAt);
  const isLateNight = slot.includes("10:30");
  return (
    <div
      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
        isLateNight
          ? "border-slate-700 bg-[#282C3F] text-white dark:border-[#323846] dark:bg-[#222631]"
          : "border-[#FC8019]/30 bg-[#FFF3E8] text-[#282C3F] dark:border-[#FC8019]/40 dark:bg-[#FC8019]/15 dark:text-gray-100"
      }`}
    >
      <Clock className="h-4 w-4 text-[#FC8019]" />
      <div>
        <div className="text-[11px] opacity-80">{slot}</div>
        <div className="tabular-nums text-sm font-extrabold">{countdown} left</div>
      </div>
    </div>
  );
};

export const CityRunsScreen: React.FC<CityRunsScreenProps> = ({
  pods,
  selectedPodCode,
  onSelectPod,
  activeBatchId,
  onSelectBatch,
  cartItems,
  onAddToCart,
  onUpdateCartQty,
  onTriggerToast,
  onSearchSwiggy,
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState("");
  const [joinBatchTarget, setJoinBatchTarget] = useState<BatchSummary | null>(null);
  const [studentName, setStudentName] = useState("Kunal Verma");
  const [bhawanRoom, setBhawanRoom] = useState("Tagore B-208");
  const [lastTrace, setLastTrace] = useState<MCPTraceEntry[]>([]);

  const { data: batches = [], isLoading } = useQuery({
    queryKey: ["batches", selectedPodCode],
    queryFn: () => api.getBatches(selectedPodCode),
    refetchInterval: 8000,
  });

  const featuredBatch =
    batches.find((b) => b.id === activeBatchId) ||
    batches.find((b) => b.status === "OPEN" || b.status === "EXTENDED") ||
    batches[0] ||
    null;

  useEffect(() => {
    if (featuredBatch && featuredBatch.id !== activeBatchId) {
      onSelectBatch(featuredBatch.id);
    }
  }, [featuredBatch, activeBatchId, onSelectBatch]);

  const { connected, lastEventMessage } = useBatchWebSocket(featuredBatch?.id ?? null);

  const { data: menuResponse } = useQuery({
    queryKey: ["menu", joinBatchTarget?.restaurant_id],
    queryFn: () => api.getRestaurantMenu(joinBatchTarget!.restaurant_id),
    enabled: !!joinBatchTarget,
  });

  const simulateMutation = useMutation({
    mutationFn: (batchId: number) => api.simulateNeighborOrder(batchId),
    onSuccess: (res) => {
      setLastTrace(res.traces);
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batch-detail", res.batch.id] });
      queryClient.invalidateQueries({ queryKey: ["ops-overview"] });

      if (res.batch.current_orders >= 20) {
        onTriggerToast(
          `${res.order.student_name} (${res.order.bhawan_room}) just joined — ₹15 delivery unlocked for everyone!`,
          `${res.batch.restaurant_name} reached ${res.batch.current_orders}/${res.batch.target_orders} orders.`,
          "emerald"
        );
      } else {
        onTriggerToast(
          `${res.order.student_name} (${res.order.bhawan_room}) joined the City-Run`,
          `${res.batch.current_orders}/${res.batch.target_orders} orders pooled • ${Math.max(0, 20 - res.batch.current_orders)} more for ₹15 tier.`,
          "orange"
        );
      }
    },
  });

  const joinMutation = useMutation({
    mutationFn: (payload: { batchId: number; itemId: string; quantity?: number }) =>
      api.joinBatch(payload.batchId, {
        student_name: studentName,
        bhawan_room: bhawanRoom,
        items: [{ mcp_item_id: payload.itemId, quantity: payload.quantity ?? 1 }],
      }),
    onSuccess: (res) => {
      setLastTrace(res.traces);
      setJoinBatchTarget(null);
      onSelectBatch(res.batch.id);
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batch-detail", res.batch.id] });
      onTriggerToast(
        `Order locked in Batch #${res.batch.id} (${res.pickup_token.token_code})`,
        `${res.batch.restaurant_name} • ${res.batch.current_orders}/${res.batch.target_orders} orders.`,
        "emerald"
      );
    },
  });

  const getCartQty = (mcpItemId: string, batchId: number) =>
    cartItems.find((c) => c.mcp_item_id === mcpItemId && c.batch_id === batchId)?.quantity ?? 0;

  const dinnerBatch = batches.find((b) => b.run_slot.includes("7:30")) || featuredBatch;
  const lateBatch = batches.find((b) => b.run_slot.includes("10:30"));

  const normalizedQuery = searchText.trim().toLowerCase();
  const filteredBatches = normalizedQuery
    ? batches.filter((b) => {
        const meta = RESTAURANT_CARD_META[b.restaurant_id];
        const haystack = [
          b.restaurant_name,
          b.restaurant_area,
          b.run_slot,
          ...b.cuisine_tags,
          meta?.featuredItem.item_name ?? "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      })
    : batches;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchText.trim();
    if (!cleaned) {
      navigate("/ai-coordinator");
      return;
    }
    if (onSearchSwiggy) {
      onSearchSwiggy(cleaned);
    } else {
      navigate("/ai-coordinator");
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Food Search Bar (filters batches + routes straight into Swiggy Live MCP) */}
      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24] sm:flex-row sm:items-center sm:p-3"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search any dish or restaurant (e.g., cold coffee, masala dosa, biryani)..."
            aria-label="Search any dish or restaurant on Swiggy"
            className="w-full rounded-xl border border-slate-200 bg-[#F2F3F7] py-2.5 pl-10 pr-9 text-sm font-semibold text-[#282C3F] placeholder:text-slate-400 focus:border-[#FC8019] focus:bg-white focus:outline-none dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-100 dark:placeholder:text-gray-500 dark:focus:bg-[#222631]"
          />
          {searchText && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchText("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-gray-500 dark:hover:bg-[#2A2F3D] dark:hover:text-gray-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#FC8019] px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#E56D0A]"
        >
          <Search className="h-3.5 w-3.5" />
          <span>Search Swiggy</span>
        </button>
      </form>
      {/* Hero Banner: Parul University City-Runs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24] sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-[#FFF3E8] px-3 py-1 text-xs font-bold text-[#FC8019] dark:bg-[#FC8019]/15">
              <Radio className={`h-3.5 w-3.5 ${connected ? "animate-pulse text-[#1BA672] dark:text-[#22C58B]" : ""}`} />
              <span>
                {connected ? "Live WebSocket Sync Active" : "Campus Batch Feed"} • Parul University (12–18 km from Vadodara)
              </span>
            </div>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#282C3F] dark:text-gray-100 sm:text-3xl">
              Scheduled City-Runs to Your Hostel Pod
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-gray-400">
              Pool orders with neighbors in your Bhawan cluster to cut long-distance Vadodara delivery fees from{" "}
              <span className="font-bold text-slate-800 line-through dark:text-gray-300">₹85 solo</span> to{" "}
              <span className="font-extrabold text-[#1BA672] dark:text-[#22C58B]">₹20</span> — dropping to{" "}
              <span className="font-extrabold text-[#FC8019]">₹15</span> at 20+ orders.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            {dinnerBatch && (
              <RunCountdownBadge slot="7:30 PM Dinner Run" cutoffAt={dinnerBatch.cutoff_at} />
            )}
            {lateBatch && (
              <RunCountdownBadge slot="10:30 PM Late-Night Run" cutoffAt={lateBatch.cutoff_at} />
            )}
          </div>
        </div>

        {/* Hostel Pod Pills */}
        <div className="mt-5 flex flex-wrap gap-2">
          {pods.map((pod) => {
            const active = pod.code === selectedPodCode;
            return (
              <button
                key={pod.code}
                type="button"
                onClick={() => onSelectPod(pod.code)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? "border-[#FC8019] bg-[#FC8019] text-white shadow-sm"
                    : "border-slate-200 bg-[#F2F3F7] text-[#282C3F] hover:border-[#FC8019]/50 hover:bg-[#FFF3E8] dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-200 dark:hover:border-[#FC8019]/60 dark:hover:bg-[#FC8019]/15"
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>{pod.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Featured Batch Live Progress Card */}
      {featuredBatch && (
        <motion.div
          layout
          className="rounded-2xl border-2 border-[#FC8019]/25 bg-white p-5 shadow-sm dark:border-[#FC8019]/35 dark:bg-[#1A1D24] sm:p-6"
        >
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#282C3F] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white dark:bg-[#222631]">
                  {featuredBatch.run_slot}
                </span>
                <span className="rounded-md bg-[#FFF3E8] px-2.5 py-1 text-[11px] font-extrabold text-[#FC8019] dark:bg-[#FC8019]/15">
                  {featuredBatch.status}
                </span>
                <span className="text-xs font-semibold text-slate-500 dark:text-gray-400">
                  Pod: {featuredBatch.pod_short_name} • {featuredBatch.restaurant_area} ({featuredBatch.distance_km} km)
                </span>
              </div>
              <h2 className="mt-2 text-xl font-extrabold text-[#282C3F] dark:text-gray-100">
                {featuredBatch.restaurant_name}
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-gray-400">
                100% Swiggy MCP base cart ({featuredBatch.mcp_cart_ref}) + Rasadhara row-locked pod pooling
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => simulateMutation.mutate(featuredBatch.id)}
                disabled={
                  simulateMutation.isPending ||
                  (featuredBatch.status !== "OPEN" && featuredBatch.status !== "EXTENDED") ||
                  featuredBatch.current_orders >= featuredBatch.max_capacity
                }
                className="inline-flex items-center gap-2 rounded-xl bg-[#FC8019] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#E56D0A] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {simulateMutation.isPending ? "Simulating..." : "+ Simulate Neighbor Order"}
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectBatch(featuredBatch.id);
                  navigate("/pod-cart");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-[#282C3F] transition hover:bg-slate-50 dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-100 dark:hover:bg-[#2A2F3D]"
              >
                Open Pod Cart <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Animated Progress Bar: 14 / 20 orders & Rs 85 -> Rs 20 -> Rs 15 UNLOCKED */}
          <div className="mt-5 rounded-xl bg-[#F2F3F7] p-4 dark:bg-[#222631]">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <div className="flex items-center gap-2 text-[#282C3F] dark:text-gray-100">
                <Users className="h-4 w-4 text-[#FC8019]" />
                <motion.span
                  key={featuredBatch.current_orders}
                  initial={{ scale: 1.15, color: "#FC8019" }}
                  animate={{ scale: 1, color: "currentColor" }}
                  className="tabular-nums text-sm font-extrabold"
                >
                  {featuredBatch.current_orders} / {featuredBatch.target_orders} orders
                </motion.span>
                <span className="text-slate-500 dark:text-gray-400">
                  (Min {featuredBatch.min_orders} • Cap {featuredBatch.max_capacity})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="tabular-nums rounded-lg bg-white px-2.5 py-1 text-slate-400 line-through dark:bg-[#1A1D24] dark:text-gray-500">
                  ₹{featuredBatch.solo_fee_inr} Solo
                </span>

                <AnimatePresence mode="wait">
                  {featuredBatch.current_orders >= 20 ? (
                    <motion.div
                      key="unlocked-15"
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: "spring", stiffness: 260, damping: 18 }}
                      className="flex items-center gap-1.5"
                    >
                      <span className="tabular-nums rounded-lg bg-white px-2 py-1 text-slate-400 line-through dark:bg-[#1A1D24] dark:text-gray-500">
                        ₹20
                      </span>
                      <motion.span
                        animate={{ scale: [1, 1.06, 1] }}
                        transition={{ duration: 0.8, repeat: 2 }}
                        className="tabular-nums rounded-lg bg-[#1BA672] px-3 py-1 font-extrabold text-white shadow-sm"
                      >
                        ₹15 UNLOCKED
                      </motion.span>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="tier-20"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="flex items-center gap-2"
                    >
                      <span className="tabular-nums rounded-lg bg-[#1BA672] px-2.5 py-1 font-extrabold text-white">
                        ₹{featuredBatch.pooled_fee_inr} Current Share
                      </span>
                      <span className="tabular-nums rounded-lg bg-[#FFF3E8] px-2.5 py-1 font-bold text-[#FC8019] dark:bg-[#FC8019]/15">
                        {20 - featuredBatch.current_orders} more for ₹15 tier
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            <div className="relative h-3.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#1A1D24]">
              <motion.div
                initial={false}
                animate={{
                  width: `${Math.min(100, Math.round((featuredBatch.current_orders / featuredBatch.target_orders) * 100))}%`,
                }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
                className={`h-full rounded-full ${
                  featuredBatch.current_orders >= 20 ? "bg-[#1BA672]" : "bg-[#FC8019]"
                }`}
              />
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-gray-400">
              <span>0 orders (₹85 solo)</span>
              <span>12 min threshold (₹20 pooled)</span>
              <span>20 target (drops to ₹15)</span>
            </div>
          </div>

          {(lastEventMessage || simulateMutation.isError) && (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#1BA672] dark:border-[#1BA672]/35 dark:bg-[#1BA672]/15 dark:text-[#22C58B]">
              <span>
                {simulateMutation.isError
                  ? (simulateMutation.error as Error).message
                  : lastEventMessage}
              </span>
              <span className="text-[11px] uppercase tracking-wider">WebSocket Live</span>
            </div>
          )}
        </motion.div>
      )}

      {/* Offer-Overlay Vadodara Restaurant Cards */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-extrabold text-[#282C3F] dark:text-gray-100">
            Active Vadodara &amp; Waghodia Batches
          </h3>
          <button
            type="button"
            onClick={() => navigate("/ai-coordinator")}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FC8019] hover:underline"
          >
            <Sparkles className="h-3.5 w-3.5" /> Ask AI Meal Coordinator
          </button>
        </div>

        {isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-64 animate-pulse rounded-2xl bg-white p-5 dark:bg-[#1A1D24]" />
            ))}
          </div>
        ) : filteredBatches.length === 0 && searchText.trim() ? (
          <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-dashed border-[#FC8019]/50 bg-[#FFF3E8]/60 p-5 dark:border-[#FC8019]/40 dark:bg-[#FC8019]/10 sm:flex-row sm:items-center">
            <div className="text-sm font-bold text-[#282C3F] dark:text-gray-100">
              No active City-Run for &quot;{searchText.trim()}&quot; yet — press{" "}
              <span className="text-[#FC8019]">Enter</span> to search live on Swiggy MCP
            </div>
            <button
              type="button"
              onClick={() =>
                onSearchSwiggy ? onSearchSwiggy(searchText.trim()) : navigate("/ai-coordinator")
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#FC8019] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#E56D0A]"
            >
              <Search className="h-3.5 w-3.5" />
              Search Swiggy Live
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredBatches.map((b) => {
              const pct = Math.min(100, Math.round((b.current_orders / b.target_orders) * 100));
              const isSelected = b.id === featuredBatch?.id;
              const isUnderMin = b.current_orders < b.min_orders;
              const meta = RESTAURANT_CARD_META[b.restaurant_id] ?? {
                rating: "4.5",
                gradient: "from-orange-600 via-amber-600 to-rose-700",
                corridorTag: "Ajwa–Waghodia • Batch Ready",
                featuredItem: {
                  mcp_item_id: "DEFAULT-01",
                  item_name: "Campus Pooled Meal",
                  unit_price_inr: 149,
                  dietary_tag: "PURE_VEG" as DietaryTag,
                },
              };
              const qty = getCartQty(meta.featuredItem.mcp_item_id, b.id);
              const isJoinable = b.status === "OPEN" || b.status === "EXTENDED";

              return (
                <div
                  key={b.id}
                  onClick={() => onSelectBatch(b.id)}
                  className={`cursor-pointer overflow-hidden rounded-2xl border bg-white shadow-sm transition hover:shadow-md dark:bg-[#1A1D24] ${
                    isSelected
                      ? "border-[#FC8019] ring-2 ring-[#FC8019]/15"
                      : "border-slate-200 dark:border-[#2A2F3D]"
                  }`}
                >
                  {/* Swiggy Offer-Overlay Card Header */}
                  <div className={`relative h-28 bg-gradient-to-br ${meta.gradient} p-3.5 text-white`}>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 rounded-md bg-black/35 px-2 py-0.5 text-[10px] font-extrabold backdrop-blur-sm">
                        <Flame className="h-3 w-3 text-[#FC8019]" />
                        {b.run_slot}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          b.status === "OPEN"
                            ? "bg-emerald-500 text-white"
                            : b.status === "EXTENDED"
                              ? "bg-amber-400 text-slate-900"
                              : "bg-slate-900/70 text-white"
                        }`}
                      >
                        {b.status}
                      </span>
                    </div>

                    {/* Subtle Dark Bottom Gradient Overlay */}
                    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3.5 pb-2.5 pt-6">
                      <div className="tabular-nums text-base font-extrabold tracking-tight text-white">
                        {b.current_orders >= 20 ? "₹15 POOLED" : `SAVE ₹${b.savings_vs_solo_inr}`}
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#1BA672] px-2 py-0.5 tabular-nums text-[11px] font-extrabold text-white shadow-sm">
                        <Star className="h-3 w-3 fill-white text-white" />
                        {meta.rating}
                      </span>
                    </div>
                  </div>

                  <div className="p-4">
                    <h4 className="text-base font-extrabold text-[#282C3F] dark:text-gray-100">
                      {b.restaurant_name}
                    </h4>
                    <p className="mt-0.5 tabular-nums text-xs font-medium text-slate-500 dark:text-gray-400">
                      {b.distance_km} km • {meta.corridorTag}
                    </p>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {b.cuisine_tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[#F2F3F7] px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-[#222631] dark:text-gray-300"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>

                    <div className="mt-3.5">
                      <div className="mb-1 flex items-center justify-between text-xs font-bold">
                        <span className="tabular-nums text-[#282C3F] dark:text-gray-100">
                          {b.current_orders} / {b.target_orders} orders
                        </span>
                        <span className="tabular-nums text-[#1BA672] dark:text-[#22C58B]">
                          ₹{b.pooled_fee_inr} fee (Save ₹{b.savings_vs_solo_inr})
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#222631]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isUnderMin ? "bg-amber-500" : "bg-[#1BA672]"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      {isUnderMin && (
                        <p className="mt-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          Needs {b.min_orders - b.current_orders} more to hit min ({b.min_orders})
                        </p>
                      )}
                    </div>

                    {/* Signature Dish Quick ADD / Stepper */}
                    <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-[#F2F3F7] p-2.5 dark:border-[#2A2F3D] dark:bg-[#222631]">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <DietaryMark tag={meta.featuredItem.dietary_tag} showLabel={false} />
                          <span className="truncate text-xs font-bold text-[#282C3F] dark:text-gray-100">
                            {meta.featuredItem.item_name}
                          </span>
                        </div>
                        <div className="mt-0.5 tabular-nums text-xs font-extrabold text-slate-600 dark:text-gray-300">
                          ₹{meta.featuredItem.unit_price_inr}
                        </div>
                      </div>
                      <SwiggyAddStepper
                        quantity={qty}
                        disabled={!isJoinable}
                        onAdd={() =>
                          onAddToCart({
                            mcp_item_id: meta.featuredItem.mcp_item_id,
                            item_name: meta.featuredItem.item_name,
                            unit_price_inr: meta.featuredItem.unit_price_inr,
                            dietary_tag: meta.featuredItem.dietary_tag,
                            batch_id: b.id,
                            restaurant_id: b.restaurant_id,
                            restaurant_name: b.restaurant_name,
                            pooled_fee_inr: b.pooled_fee_inr,
                            solo_fee_inr: b.solo_fee_inr,
                          })
                        }
                        onIncrement={() => onUpdateCartQty(meta.featuredItem.mcp_item_id, b.id, 1)}
                        onDecrement={() => onUpdateCartQty(meta.featuredItem.mcp_item_id, b.id, -1)}
                      />
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectBatch(b.id);
                          setJoinBatchTarget(b);
                        }}
                        disabled={!isJoinable}
                        className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-extrabold text-[#282C3F] transition hover:border-[#FC8019] hover:text-[#FC8019] disabled:opacity-40 dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-100 dark:hover:border-[#FC8019]"
                      >
                        Full Menu &amp; Join
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectBatch(b.id);
                          simulateMutation.mutate(b.id);
                        }}
                        disabled={!isJoinable}
                        className="rounded-xl bg-[#FFF3E8] px-3 py-2 text-xs font-extrabold text-[#FC8019] transition hover:bg-[#FC8019] hover:text-white disabled:opacity-40 dark:bg-[#FC8019]/15"
                        title="Simulate a neighbor joining"
                      >
                        +1 Sim
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Architectural Trace Pill */}
      {lastTrace.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#2A2F3D] dark:bg-[#1A1D24]">
          <div className="flex items-center gap-2 font-extrabold text-[#282C3F] dark:text-gray-100">
            <ShieldCheck className="h-4 w-4 text-[#1BA672] dark:text-[#22C58B]" />
            Latest Boundary Execution Trace ({lastTrace.length} steps)
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {lastTrace.map((t, idx) => (
              <div key={idx} className="rounded-xl bg-[#F2F3F7] p-2.5 dark:bg-[#222631]">
                <div className="flex items-center justify-between">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                      t.layer === "SWIGGY_MCP"
                        ? "bg-[#FFF3E8] text-[#FC8019] dark:bg-[#FC8019]/15"
                        : "bg-emerald-100 text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]"
                    }`}
                  >
                    {t.layer}
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-gray-400">{t.latency_ms} ms</span>
                </div>
                <div className="mt-1 font-bold text-[#282C3F] dark:text-gray-100">{t.tool}</div>
                <div className="text-[11px] text-slate-500 dark:text-gray-400">{t.status}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Full Menu Modal with Swiggy ADD / Stepper Buttons */}
      {joinBatchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#2A2F3D] dark:bg-[#1A1D24]">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-extrabold uppercase text-[#FC8019]">
                  {joinBatchTarget.run_slot} • ₹{joinBatchTarget.pooled_fee_inr} Pooled Fee
                </span>
                <h3 className="text-lg font-extrabold text-[#282C3F] dark:text-gray-100">
                  {joinBatchTarget.restaurant_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setJoinBatchTarget(null)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 dark:text-gray-400 dark:hover:bg-[#222631]"
              >
                Close
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-500 dark:text-gray-400">Student Name</label>
                <input
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#282C3F] focus:border-[#FC8019] focus:outline-none dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-100"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500 dark:text-gray-400">Bhawan &amp; Room</label>
                <input
                  value={bhawanRoom}
                  onChange={(e) => setBhawanRoom(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#282C3F] focus:border-[#FC8019] focus:outline-none dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-100"
                />
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#282C3F] dark:text-gray-100">
                <Utensils className="h-3.5 w-3.5 text-[#FC8019]" />
                Swiggy MCP Menu
              </div>
              <div className="max-h-60 space-y-2.5 overflow-y-auto pr-1">
                {menuResponse?.restaurant.menu.map((item) => {
                  const qty = getCartQty(item.mcp_item_id, joinBatchTarget.id);
                  return (
                    <div
                      key={item.mcp_item_id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-[#2A2F3D] dark:bg-[#222631]/60"
                    >
                      <div>
                        <div className="text-xs font-bold text-[#282C3F] dark:text-gray-100">{item.item_name}</div>
                        <div className="mt-1 flex items-center gap-2">
                          <DietaryMark tag={item.dietary_tag} />
                          <span className="tabular-nums text-xs font-extrabold text-[#282C3F] dark:text-gray-100">
                            ₹{item.unit_price_inr}
                          </span>
                          {item.protein_g && (
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-gray-400">
                              {item.protein_g}g protein
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <SwiggyAddStepper
                          quantity={qty}
                          onAdd={() =>
                            onAddToCart({
                              mcp_item_id: item.mcp_item_id,
                              item_name: item.item_name,
                              unit_price_inr: item.unit_price_inr,
                              dietary_tag: item.dietary_tag,
                              batch_id: joinBatchTarget.id,
                              restaurant_id: joinBatchTarget.restaurant_id,
                              restaurant_name: joinBatchTarget.restaurant_name,
                              pooled_fee_inr: joinBatchTarget.pooled_fee_inr,
                              solo_fee_inr: joinBatchTarget.solo_fee_inr,
                            })
                          }
                          onIncrement={() => onUpdateCartQty(item.mcp_item_id, joinBatchTarget.id, 1)}
                          onDecrement={() => onUpdateCartQty(item.mcp_item_id, joinBatchTarget.id, -1)}
                        />
                        <button
                          type="button"
                          disabled={joinMutation.isPending}
                          onClick={() =>
                            joinMutation.mutate({
                              batchId: joinBatchTarget.id,
                              itemId: item.mcp_item_id,
                              quantity: Math.max(1, qty),
                            })
                          }
                          className="rounded-lg bg-[#FC8019] px-2.5 py-2 text-[11px] font-extrabold text-white hover:bg-[#E56D0A] disabled:opacity-50"
                        >
                          Lock
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setJoinBatchTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 dark:border-[#2A2F3D] dark:text-gray-300"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => {
                  setJoinBatchTarget(null);
                  navigate("/pod-cart");
                }}
                className="rounded-xl bg-[#1BA672] px-4 py-2 text-xs font-extrabold text-white hover:opacity-90"
              >
                View Pod Cart →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
