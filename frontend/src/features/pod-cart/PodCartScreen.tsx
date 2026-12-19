import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  IndianRupee,
  Merge,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
  XCircle,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { DietaryMark } from "../../components/DietaryBadge";
import { useBatchWebSocket } from "../../hooks/useBatchWebSocket";

interface PodCartScreenProps {
  selectedPodCode: string;
  activeBatchId: number | null;
  onSelectBatch: (batchId: number) => void;
  studentRewardsEnabled: boolean;
  onToggleStudentRewards: (enabled: boolean) => void;
}

export const PodCartScreen: React.FC<PodCartScreenProps> = ({
  selectedPodCode,
  activeBatchId,
  onSelectBatch,
  studentRewardsEnabled,
  onToggleStudentRewards,
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [fallbackFeedback, setFallbackFeedback] = useState<string | null>(null);

  const { data: batches = [] } = useQuery({
    queryKey: ["batches", selectedPodCode],
    queryFn: () => api.getBatches(selectedPodCode),
  });

  const { data: allBatches = [] } = useQuery({
    queryKey: ["batches", "ALL"],
    queryFn: () => api.getBatches(),
  });

  const effectiveBatchId = activeBatchId ?? batches[0]?.id ?? 1;
  useBatchWebSocket(effectiveBatchId);

  const { data: detail, isLoading } = useQuery({
    queryKey: ["batch-detail", effectiveBatchId],
    queryFn: () => api.getBatchDetail(effectiveBatchId),
    enabled: !!effectiveBatchId,
  });

  const upiMutation = useMutation({
    mutationFn: (orderId: number) => api.sendUpiSplit(orderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["batch-detail", effectiveBatchId] });
    },
  });

  const markPaidMutation = useMutation({
    mutationFn: (orderId: number) => api.markOrderPaid(orderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["batch-detail", effectiveBatchId] });
    },
  });

  const fallbackMutation = useMutation({
    mutationFn: (payload: {
      batchId: number;
      strategy: "EXTEND_10M" | "MERGE_POD" | "CANCEL_REFUND";
    }) => api.triggerFallback(payload.batchId, { strategy: payload.strategy }),
    onSuccess: (res) => {
      setFallbackFeedback(res.message);
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batch-detail", res.batch.id] });
      queryClient.invalidateQueries({ queryKey: ["ops-overview"] });
    },
  });

  const batch = detail?.batch;
  const orders = detail?.orders ?? [];
  const primaryOrderId = orders[0]?.id ?? null;
  const activePooledFee = batch?.pooled_fee_inr ?? 20;
  const effectiveMyFee = studentRewardsEnabled ? 0 : activePooledFee;
  const effectiveMySavings = (batch?.solo_fee_inr ?? 85) - effectiveMyFee;
  const monthlyCampusSavings = 1220 + (studentRewardsEnabled ? activePooledFee : 0);
  const underFillBatch =
    batches.find((b) => b.current_orders < b.min_orders && b.status === "OPEN") ||
    allBatches.find((b) => b.current_orders < b.min_orders && b.status === "OPEN") ||
    batch;

  return (
    <div className="space-y-6">
      {/* Batch Switcher Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold text-slate-500">Inspect Pod Cart:</span>
          {allBatches.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectBatch(b.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                b.id === effectiveBatchId
                  ? "border-[#FC8019] bg-[#FFF3E8] text-[#FC8019]"
                  : "border-slate-200 bg-[#F2F3F7] text-[#282C3F] hover:bg-slate-100"
              }`}
            >
              #{b.id} {b.restaurant_name.split(" ")[0]} ({b.current_orders}/{b.target_orders})
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => navigate("/pickup")}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#282C3F] px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
        >
          Go to Pickup QR <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {isLoading || !batch ? (
        <div className="h-64 animate-pulse rounded-2xl bg-white p-6" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left 2 cols: Neighbor Social Proof + Itemized UPI Split */}
          <div className="space-y-6 lg:col-span-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span className="text-xs font-extrabold uppercase text-[#FC8019]">
                    {batch.pod_name} • {batch.run_slot}
                  </span>
                  <h1 className="mt-1 text-2xl font-extrabold text-[#282C3F]">
                    {batch.restaurant_name} Pod Cart
                  </h1>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {batch.current_orders} students pooled • Status: <strong>{batch.status}</strong>
                  </p>
                </div>

                {/* Solo vs Pooled Savings Badge */}
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-right">
                  <div className="text-[11px] font-bold uppercase text-[#1BA672]">
                    Solo vs. Your Delivery Fee
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-end gap-2">
                    <span className="tabular-nums text-sm font-bold text-slate-400 line-through">
                      ₹{batch.solo_fee_inr}
                    </span>
                    {studentRewardsEnabled ? (
                      <>
                        <span className="tabular-nums text-sm font-bold text-slate-400 line-through">
                          ₹{batch.pooled_fee_inr}
                        </span>
                        <span className="rounded-md bg-[#1BA672] px-2 py-0.5 tabular-nums text-sm font-extrabold text-white">
                          ₹0 FREE
                        </span>
                      </>
                    ) : (
                      <span className="tabular-nums text-2xl font-extrabold text-[#1BA672]">
                        ₹{batch.pooled_fee_inr}
                      </span>
                    )}
                  </div>
                  <div className="tabular-nums text-[11px] font-extrabold text-[#1BA672]">
                    Save ₹{effectiveMySavings} on your order
                  </div>
                </div>
              </div>

              {/* Swiggy Student Rewards Interactive Switch Card */}
              <div className="mt-5 rounded-2xl border border-[#FC8019]/30 bg-gradient-to-r from-[#FFF3E8] via-white to-emerald-50/70 p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FC8019] text-white shadow-sm">
                      <Award className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-[#282C3F]">
                          Swiggy Student Rewards
                        </span>
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-[#1BA672]">
                          Parul University Verified Student
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs font-medium text-slate-600">
                        {studentRewardsEnabled ? (
                          <>
                            Your pooled fee{" "}
                            <span className="tabular-nums font-bold text-slate-400 line-through">
                              ₹{batch.pooled_fee_inr}
                            </span>{" "}
                            is waived to{" "}
                            <span className="rounded bg-[#1BA672] px-1.5 py-0.5 tabular-nums text-[11px] font-extrabold text-white">
                              ₹0 FREE
                            </span>{" "}
                            for {orders[0]?.student_name ?? "your order"}.
                          </>
                        ) : (
                          <>
                            Toggle ON to waive your{" "}
                            <span className="tabular-nums font-bold text-[#282C3F]">
                              ₹{batch.pooled_fee_inr}
                            </span>{" "}
                            pooled fee to ₹0 on verified campus runs.
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-right">
                      <div className="flex items-center justify-end gap-1 text-[10px] font-bold uppercase text-[#1BA672]">
                        <Sparkles className="h-3 w-3" /> Monthly Campus Savings
                      </div>
                      <div className="tabular-nums text-xs font-extrabold text-[#282C3F]">
                        ₹{monthlyCampusSavings.toLocaleString("en-IN")} saved this month
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={studentRewardsEnabled}
                      aria-label="Toggle Swiggy Student Rewards"
                      onClick={() => onToggleStudentRewards(!studentRewardsEnabled)}
                      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#FC8019]/50 ${
                        studentRewardsEnabled ? "bg-[#1BA672]" : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          studentRewardsEnabled ? "translate-x-5" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Neighbor Social Proof Avatars */}
              <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-[#F2F3F7] p-3.5">
                <div className="flex -space-x-2">
                  {orders.slice(0, 6).map((o) => (
                    <div
                      key={o.id}
                      title={`${o.student_name} (${o.bhawan_room})`}
                      className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#FC8019] text-xs font-extrabold text-white"
                    >
                      {o.student_name.slice(0, 1).toUpperCase()}
                    </div>
                  ))}
                  {orders.length > 6 && (
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#282C3F] text-[11px] font-extrabold text-white">
                      +{orders.length - 6}
                    </div>
                  )}
                </div>
                <div className="text-xs font-semibold text-[#282C3F]">
                  <Users className="mr-1 inline h-3.5 w-3.5 text-[#FC8019]" />
                  {orders
                    .slice(0, 4)
                    .map((o) => o.student_name)
                    .join(", ")}
                  {orders.length > 4 ? ` & ${orders.length - 4} hostel neighbors` : ""} are in this run
                </div>
              </div>

              {batch.fallback_note && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                  <strong>Fallback Applied:</strong> {batch.fallback_note}
                </div>
              )}

              {/* Per-Student Itemized Breakdown */}
              <div className="mt-5 space-y-3">
                {orders.map((order) => {
                  const isMyOrder = order.id === primaryOrderId;
                  const appliedFee =
                    isMyOrder && studentRewardsEnabled ? 0 : order.delivery_share_inr;
                  const appliedTotal = order.food_subtotal_inr + appliedFee;
                  return (
                    <div
                      key={order.id}
                      className={`rounded-xl border p-4 transition hover:border-slate-300 ${
                        isMyOrder && studentRewardsEnabled
                          ? "border-[#1BA672]/40 bg-emerald-50/20"
                          : "border-slate-200"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-extrabold text-[#282C3F]">
                              {order.student_name}
                            </span>
                            {isMyOrder && (
                              <span className="rounded-md bg-[#282C3F] px-2 py-0.5 text-[10px] font-extrabold text-white">
                                You
                              </span>
                            )}
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                              {order.bhawan_room}
                            </span>
                            {order.pickup_token && (
                              <span className="rounded-md bg-[#FFF3E8] px-2 py-0.5 text-[11px] font-extrabold text-[#FC8019]">
                                {order.pickup_token.token_code}
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 space-y-1">
                            {order.items.map((it) => (
                              <div key={it.id} className="flex items-center gap-2 text-xs text-slate-600">
                                <DietaryMark tag={it.dietary_tag} showLabel={false} />
                                <span className="font-semibold text-[#282C3F]">
                                  {it.quantity}× {it.item_name}
                                </span>
                                <span className="tabular-nums text-slate-500">₹{it.unit_price_inr}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="flex items-center justify-end gap-1.5 text-[11px] font-semibold text-slate-500">
                            <span className="tabular-nums">Food ₹{order.food_subtotal_inr} +</span>
                            {isMyOrder && studentRewardsEnabled ? (
                              <>
                                <span className="tabular-nums text-slate-400 line-through">
                                  ₹{order.delivery_share_inr}
                                </span>
                                <span className="rounded bg-[#1BA672] px-1.5 py-0.5 tabular-nums text-[10px] font-extrabold text-white">
                                  ₹0 FREE
                                </span>
                              </>
                            ) : (
                              <span className="tabular-nums">Pool ₹{order.delivery_share_inr}</span>
                            )}
                          </div>
                          <div className="tabular-nums text-lg font-extrabold text-[#282C3F]">
                            ₹{appliedTotal}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                                order.payment_status === "PAID"
                                  ? "bg-emerald-50 text-[#1BA672]"
                                  : order.payment_status === "UPI_SENT"
                                    ? "bg-amber-50 text-amber-700"
                                    : order.payment_status === "REFUNDED"
                                      ? "bg-rose-50 text-rose-700"
                                      : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {order.payment_status}
                            </span>
                            {order.payment_status === "PENDING" && (
                              <button
                                type="button"
                                onClick={() => upiMutation.mutate(order.id)}
                                disabled={upiMutation.isPending}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#FC8019] px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-[#E56D0A]"
                              >
                                <Send className="h-3 w-3" /> Send Simulated UPI Split
                              </button>
                            )}
                            {order.payment_status !== "PAID" && order.payment_status !== "REFUNDED" && (
                              <button
                                type="button"
                                onClick={() => markPaidMutation.mutate(order.id)}
                                disabled={markPaidMutation.isPending}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#1BA672] px-2.5 py-1 text-[11px] font-extrabold text-white hover:opacity-90"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Mark Paid
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Col: Under-Fill Batch Fallback Simulator */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-amber-700">
                <ShieldAlert className="h-4 w-4 text-[#FC8019]" />
                Under-Fill Batch Fallback Simulator
              </div>
              <p className="mt-2 text-xs text-slate-600">
                If a City-Run batch is below <strong className="text-[#282C3F]">min_orders (12)</strong> at cut-off, Rasadhara deterministically executes one of three protection fallbacks:
              </p>

              {underFillBatch && (
                <div className="mt-3 rounded-xl bg-[#F2F3F7] p-3 text-xs">
                  <div className="font-extrabold text-[#282C3F]">
                    Target: #{underFillBatch.id} {underFillBatch.restaurant_name}
                  </div>
                  <div className="mt-0.5 text-slate-600">
                    {underFillBatch.pod_short_name} • {underFillBatch.current_orders}/{underFillBatch.min_orders} min ({underFillBatch.status})
                  </div>
                </div>
              )}

              <div className="mt-4 space-y-2.5">
                <button
                  type="button"
                  disabled={!underFillBatch || fallbackMutation.isPending}
                  onClick={() =>
                    underFillBatch &&
                    fallbackMutation.mutate({
                      batchId: underFillBatch.id,
                      strategy: "EXTEND_10M",
                    })
                  }
                  className="flex w-full items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-left text-xs font-extrabold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-700" />
                    Extend Cut-off +10 Mins
                  </span>
                  <span className="text-[10px] uppercase">EXTEND_10M</span>
                </button>

                <button
                  type="button"
                  disabled={!underFillBatch || fallbackMutation.isPending}
                  onClick={() =>
                    underFillBatch &&
                    fallbackMutation.mutate({
                      batchId: underFillBatch.id,
                      strategy: "MERGE_POD",
                    })
                  }
                  className="flex w-full items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-left text-xs font-extrabold text-indigo-900 transition hover:bg-indigo-100 disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <Merge className="h-4 w-4 text-indigo-700" />
                    Merge with Neighboring Pod
                  </span>
                  <span className="text-[10px] uppercase">MERGE_POD</span>
                </button>

                <button
                  type="button"
                  disabled={!underFillBatch || fallbackMutation.isPending}
                  onClick={() =>
                    underFillBatch &&
                    fallbackMutation.mutate({
                      batchId: underFillBatch.id,
                      strategy: "CANCEL_REFUND",
                    })
                  }
                  className="flex w-full items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-left text-xs font-extrabold text-rose-900 transition hover:bg-rose-100 disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <XCircle className="h-4 w-4 text-rose-700" />
                    Cancel &amp; Instant UPI Refund
                  </span>
                  <span className="text-[10px] uppercase">CANCEL_REFUND</span>
                </button>
              </div>

              {(fallbackFeedback || fallbackMutation.isError) && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-[#282C3F] p-3 text-xs font-semibold text-white">
                  <AlertTriangle className="mr-1.5 inline h-3.5 w-3.5 text-[#FC8019]" />
                  {fallbackMutation.isError
                    ? (fallbackMutation.error as Error).message
                    : fallbackFeedback}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#282C3F]">
                <IndianRupee className="h-4 w-4 text-[#1BA672]" />
                UPI Split Summary
              </div>
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Paid Students</span>
                  <span className="font-extrabold text-[#1BA672]">
                    {orders.filter((o) => o.payment_status === "PAID").length} / {orders.length}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Your Delivery Share</span>
                  <span className="tabular-nums font-extrabold text-[#1BA672]">
                    {studentRewardsEnabled ? (
                      <>
                        <span className="mr-1.5 text-slate-400 line-through">
                          ₹{batch.pooled_fee_inr}
                        </span>
                        ₹0 FREE
                      </>
                    ) : (
                      `₹${batch.pooled_fee_inr} / order`
                    )}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-2">
                  <span className="text-slate-500">Total Batch Savings</span>
                  <span className="tabular-nums font-extrabold text-[#FC8019]">
                    ₹
                    {batch.current_orders * batch.savings_vs_solo_inr +
                      (studentRewardsEnabled ? batch.pooled_fee_inr : 0)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
