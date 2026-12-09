import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Clock,
  Flame,
  MapPin,
  Plus,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  Utensils,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import type { BatchSummary, CampusPod, MCPTraceEntry } from "../../api/types";
import { DietaryMark } from "../../components/DietaryBadge";
import { useBatchWebSocket } from "../../hooks/useBatchWebSocket";

interface CityRunsScreenProps {
  pods: CampusPod[];
  selectedPodCode: string;
  onSelectPod: (code: string) => void;
  activeBatchId: number | null;
  onSelectBatch: (batchId: number) => void;
}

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
          ? "border-slate-700 bg-[#282C3F] text-white"
          : "border-[#FC8019]/30 bg-[#FFF3E8] text-[#282C3F]"
      }`}
    >
      <Clock className={`h-4 w-4 ${isLateNight ? "text-[#FC8019]" : "text-[#FC8019]"}`} />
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
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [joinBatchTarget, setJoinBatchTarget] = useState<BatchSummary | null>(null);
  const [studentName, setStudentName] = useState("Kunal Verma");
  const [bhawanRoom, setBhawanRoom] = useState("Tagore B-208");
  const [selectedItemId, setSelectedItemId] = useState<string>("");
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

  useEffect(() => {
    if (menuResponse?.restaurant.menu.length) {
      setSelectedItemId(menuResponse.restaurant.menu[0].mcp_item_id);
    }
  }, [menuResponse]);

  const simulateMutation = useMutation({
    mutationFn: (batchId: number) => api.simulateNeighborOrder(batchId),
    onSuccess: (res) => {
      setLastTrace(res.traces);
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batch-detail", res.batch.id] });
      queryClient.invalidateQueries({ queryKey: ["ops-overview"] });
    },
  });

  const joinMutation = useMutation({
    mutationFn: (payload: { batchId: number; itemId: string }) =>
      api.joinBatch(payload.batchId, {
        student_name: studentName,
        bhawan_room: bhawanRoom,
        items: [{ mcp_item_id: payload.itemId, quantity: 1 }],
      }),
    onSuccess: (res) => {
      setLastTrace(res.traces);
      setJoinBatchTarget(null);
      onSelectBatch(res.batch.id);
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batch-detail", res.batch.id] });
    },
  });

  const dinnerBatch = batches.find((b) => b.run_slot.includes("7:30")) || featuredBatch;
  const lateBatch = batches.find((b) => b.run_slot.includes("10:30"));

  return (
    <div className="space-y-6">
      {/* Hero Banner: Parul University City-Runs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-[#FFF3E8] px-3 py-1 text-xs font-bold text-[#FC8019]">
              <Radio className={`h-3.5 w-3.5 ${connected ? "animate-pulse text-[#1BA672]" : ""}`} />
              <span>
                {connected ? "Live WebSocket Sync Active" : "Campus Batch Feed"} • Parul University (12–18 km from Vadodara)
              </span>
            </div>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#282C3F] sm:text-3xl">
              Scheduled City-Runs to Your Hostel Pod
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Pool orders with neighbors in your Bhawan cluster to cut long-distance Vadodara delivery fees from{" "}
              <span className="font-bold text-slate-800 line-through">₹85 solo</span> to{" "}
              <span className="font-extrabold text-[#1BA672]">₹20</span> — dropping to{" "}
              <span className="font-extrabold text-[#FC8019]">₹15</span> at 20+ orders.
            </p>
          </div>

          {/* Live Run Countdowns */}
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
                    : "border-slate-200 bg-[#F2F3F7] text-[#282C3F] hover:border-[#FC8019]/50 hover:bg-[#FFF3E8]"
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
          className="rounded-2xl border-2 border-[#FC8019]/25 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#282C3F] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white">
                  {featuredBatch.run_slot}
                </span>
                <span className="rounded-md bg-[#FFF3E8] px-2.5 py-1 text-[11px] font-extrabold text-[#FC8019]">
                  {featuredBatch.status}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  Pod: {featuredBatch.pod_short_name} • {featuredBatch.restaurant_area} ({featuredBatch.distance_km} km)
                </span>
              </div>
              <h2 className="mt-2 text-xl font-extrabold text-[#282C3F]">
                {featuredBatch.restaurant_name}
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-500">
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-[#282C3F] transition hover:bg-slate-50"
              >
                Open Pod Cart <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Progress Bar: 14 / 20 orders & Rs 85 -> Rs 20 -> Rs 15 */}
          <div className="mt-5 rounded-xl bg-[#F2F3F7] p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <div className="flex items-center gap-2 text-[#282C3F]">
                <Users className="h-4 w-4 text-[#FC8019]" />
                <span className="tabular-nums text-sm font-extrabold">
                  {featuredBatch.current_orders} / {featuredBatch.target_orders} orders
                </span>
                <span className="text-slate-500">
                  (Min {featuredBatch.min_orders} • Cap {featuredBatch.max_capacity})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-white px-2.5 py-1 text-slate-400 line-through">
                  ₹{featuredBatch.solo_fee_inr} Solo
                </span>
                <span className="rounded-lg bg-[#1BA672] px-2.5 py-1 font-extrabold text-white">
                  ₹{featuredBatch.pooled_fee_inr} Current Share
                </span>
                <span
                  className={`rounded-lg px-2.5 py-1 font-bold ${
                    featuredBatch.current_orders >= 20
                      ? "bg-emerald-100 text-[#1BA672]"
                      : "bg-[#FFF3E8] text-[#FC8019]"
                  }`}
                >
                  {featuredBatch.current_orders >= 20
                    ? "₹15 Ultra-Saver Unlocked!"
                    : `${20 - featuredBatch.current_orders} more for ₹15 tier`}
                </span>
              </div>
            </div>

            <div className="relative h-3.5 w-full overflow-hidden rounded-full bg-slate-200">
              <motion.div
                initial={false}
                animate={{
                  width: `${Math.min(100, Math.round((featuredBatch.current_orders / featuredBatch.target_orders) * 100))}%`,
                }}
                transition={{ duration: 0.4 }}
                className={`h-full rounded-full ${
                  featuredBatch.current_orders >= 20 ? "bg-[#1BA672]" : "bg-[#FC8019]"
                }`}
              />
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>0 orders (₹85 solo)</span>
              <span>12 min threshold (₹20 pooled)</span>
              <span>20 target (drops to ₹15)</span>
            </div>
          </div>

          {(lastEventMessage || simulateMutation.isError) && (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#1BA672]">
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

      {/* Vadodara Restaurant Cards for Selected Pod */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-extrabold text-[#282C3F]">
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
              <div key={i} className="h-52 animate-pulse rounded-2xl bg-white p-5" />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {batches.map((b) => {
              const pct = Math.min(100, Math.round((b.current_orders / b.target_orders) * 100));
              const isSelected = b.id === featuredBatch?.id;
              const isUnderMin = b.current_orders < b.min_orders;
              return (
                <div
                  key={b.id}
                  onClick={() => onSelectBatch(b.id)}
                  className={`cursor-pointer rounded-2xl border bg-white p-5 shadow-sm transition hover:shadow-md ${
                    isSelected ? "border-[#FC8019] ring-2 ring-[#FC8019]/15" : "border-slate-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#F2F3F7] px-2 py-0.5 text-[11px] font-bold text-[#282C3F]">
                        <Flame className="h-3 w-3 text-[#FC8019]" />
                        {b.run_slot}
                      </span>
                      <h4 className="mt-2 text-base font-extrabold text-[#282C3F]">
                        {b.restaurant_name}
                      </h4>
                      <p className="text-xs font-medium text-slate-500">
                        {b.restaurant_area} • {b.distance_km} km away
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                        b.status === "OPEN"
                          ? "bg-emerald-50 text-[#1BA672]"
                          : b.status === "EXTENDED"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {b.status}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {b.cuisine_tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-[#F2F3F7] px-2 py-0.5 text-[11px] font-semibold text-slate-600"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  <div className="mt-4">
                    <div className="mb-1 flex items-center justify-between text-xs font-bold">
                      <span className="tabular-nums text-[#282C3F]">
                        {b.current_orders} / {b.target_orders} orders
                      </span>
                      <span className="text-[#1BA672]">
                        ₹{b.pooled_fee_inr} fee (Save ₹{b.savings_vs_solo_inr})
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${
                          isUnderMin ? "bg-amber-500" : "bg-[#1BA672]"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {isUnderMin && (
                      <p className="mt-1.5 text-[11px] font-semibold text-amber-700">
                        Needs {b.min_orders - b.current_orders} more to hit min ({b.min_orders}) — fallback ready
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectBatch(b.id);
                        setJoinBatchTarget(b);
                      }}
                      disabled={b.status !== "OPEN" && b.status !== "EXTENDED"}
                      className="flex-1 rounded-xl bg-[#FC8019] px-3 py-2 text-xs font-extrabold text-white transition hover:bg-[#E56D0A] disabled:opacity-40"
                    >
                      Order &amp; Join Batch
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectBatch(b.id);
                        simulateMutation.mutate(b.id);
                      }}
                      disabled={b.status !== "OPEN" && b.status !== "EXTENDED"}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-[#282C3F] hover:bg-slate-50 disabled:opacity-40"
                      title="Simulate a neighbor joining"
                    >
                      +1 Sim
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Architectural Trace Pill */}
      {lastTrace.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs">
          <div className="flex items-center gap-2 font-extrabold text-[#282C3F]">
            <ShieldCheck className="h-4 w-4 text-[#1BA672]" />
            Latest Boundary Execution Trace ({lastTrace.length} steps)
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {lastTrace.map((t, idx) => (
              <div key={idx} className="rounded-xl bg-[#F2F3F7] p-2.5">
                <div className="flex items-center justify-between">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                      t.layer === "SWIGGY_MCP"
                        ? "bg-[#FFF3E8] text-[#FC8019]"
                        : "bg-emerald-100 text-[#1BA672]"
                    }`}
                  >
                    {t.layer}
                  </span>
                  <span className="text-[10px] text-slate-500">{t.latency_ms} ms</span>
                </div>
                <div className="mt-1 font-bold text-[#282C3F]">{t.tool}</div>
                <div className="text-[11px] text-slate-500">{t.status}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Join Batch Menu Modal */}
      {joinBatchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-extrabold uppercase text-[#FC8019]">
                  {joinBatchTarget.run_slot} • ₹{joinBatchTarget.pooled_fee_inr} Pooled Fee
                </span>
                <h3 className="text-lg font-extrabold text-[#282C3F]">
                  {joinBatchTarget.restaurant_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setJoinBatchTarget(null)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-500">Student Name</label>
                <input
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold focus:border-[#FC8019] focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">Bhawan &amp; Room</label>
                <input
                  value={bhawanRoom}
                  onChange={(e) => setBhawanRoom(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold focus:border-[#FC8019] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#282C3F]">
                <Utensils className="h-3.5 w-3.5 text-[#FC8019]" />
                Select Dish from Swiggy MCP Menu
              </div>
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {menuResponse?.restaurant.menu.map((item) => {
                  const chosen = item.mcp_item_id === selectedItemId;
                  return (
                    <label
                      key={item.mcp_item_id}
                      className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 transition ${
                        chosen
                          ? "border-[#FC8019] bg-[#FFF3E8]"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="radio"
                          name="menuItem"
                          checked={chosen}
                          onChange={() => setSelectedItemId(item.mcp_item_id)}
                          className="mt-1 accent-[#FC8019]"
                        />
                        <div>
                          <div className="text-xs font-bold text-[#282C3F]">{item.item_name}</div>
                          <div className="mt-1 flex items-center gap-2">
                            <DietaryMark tag={item.dietary_tag} />
                            {item.protein_g && (
                              <span className="text-[11px] font-semibold text-slate-500">
                                {item.protein_g}g protein
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="tabular-nums text-sm font-extrabold text-[#282C3F]">
                        ₹{item.unit_price_inr}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setJoinBatchTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedItemId || joinMutation.isPending}
                onClick={() =>
                  joinMutation.mutate({
                    batchId: joinBatchTarget.id,
                    itemId: selectedItemId,
                  })
                }
                className="rounded-xl bg-[#FC8019] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#E56D0A] disabled:opacity-50"
              >
                {joinMutation.isPending ? "Locking Batch..." : "Confirm & Join Batch"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
