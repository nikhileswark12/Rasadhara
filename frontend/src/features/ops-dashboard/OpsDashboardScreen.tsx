import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  Bike,
  CheckCircle2,
  IndianRupee,
  PackageCheck,
  QrCode,
  Sliders,
  TrendingUp,
} from "lucide-react";
import { api } from "../../api/client";
import type { BatchStatus, PickupVerifyResponse } from "../../api/types";
import { ThermalCrateMap } from "../../components/ThermalCrateMap";

export const OpsDashboardScreen: React.FC = () => {
  const queryClient = useQueryClient();

  // Interactive Recharts Unit Economics Simulator Controls
  const [ordersPerBatch, setOrdersPerBatch] = useState(20);
  const [basketSizeInr, setBasketSizeInr] = useState(160);
  const [pooledFeeInr, setPooledFeeInr] = useState(20);

  // QR Token / PIN Handover Verifier State
  const [tokenInput, setTokenInput] = useState("#PU-TAG-08");
  const [pinInput, setPinInput] = useState("4829");
  const [verifyResult, setVerifyResult] = useState<PickupVerifyResponse | null>(null);

  const { data: overview, isLoading } = useQuery({
    queryKey: ["ops-overview"],
    queryFn: () => api.getOpsOverview(),
    refetchInterval: 8000,
  });

  const verifyMutation = useMutation({
    mutationFn: () =>
      api.verifyPickup({
        token_code: tokenInput,
        handover_pin: pinInput || undefined,
      }),
    onSuccess: (res) => {
      setVerifyResult(res);
      queryClient.invalidateQueries({ queryKey: ["ops-overview"] });
      queryClient.invalidateQueries({ queryKey: ["pickup"] });
      queryClient.invalidateQueries({ queryKey: ["batch-detail"] });
    },
  });

  const advanceMutation = useMutation({
    mutationFn: (payload: { batchId: number; status: BatchStatus }) =>
      api.advanceBatchStatus(payload.batchId, payload.status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ops-overview"] });
      queryClient.invalidateQueries({ queryKey: ["batches"] });
    },
  });

  // Unit Economics Model for 14.5 km Vadodara -> Parul University Corridor
  const economics = useMemo(() => {
    const fixedCorridorRiderCost = 140; // Dedicated shuttle trip payout
    const soloCorridorRiderCost = 115; // Individual 14.5 km solo trip rider cost
    const commissionRate = 0.18;
    const crateHandlingPerOrder = 4;

    const unitContributionPooled =
      basketSizeInr * commissionRate + pooledFeeInr - crateHandlingPerOrder;
    const unitContributionSolo =
      basketSizeInr * commissionRate + 85 - soloCorridorRiderCost;

    const nBreakEven = Math.max(
      1,
      Math.ceil(fixedCorridorRiderCost / Math.max(1, unitContributionPooled))
    );

    const chartData = [];
    for (let n = 10; n <= 30; n += 2) {
      const pooledNet = Math.round(n * unitContributionPooled - fixedCorridorRiderCost);
      const soloNet = Math.round(n * unitContributionSolo);
      chartData.push({
        orders: n,
        PooledMargin: pooledNet,
        SoloMargin: soloNet,
      });
    }

    const selectedPooledMargin = Math.round(
      ordersPerBatch * unitContributionPooled - fixedCorridorRiderCost
    );
    const selectedSoloMargin = Math.round(ordersPerBatch * unitContributionSolo);

    return {
      nBreakEven,
      chartData,
      selectedPooledMargin,
      selectedSoloMargin,
      marginLift: selectedPooledMargin - selectedSoloMargin,
    };
  }, [ordersPerBatch, basketSizeInr, pooledFeeInr]);

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Pooled Campus Orders</span>
            <Activity className="h-4 w-4 text-[#FC8019]" />
          </div>
          <div className="mt-2 tabular-nums text-3xl font-extrabold text-[#282C3F]">
            {overview?.total_pooled_orders ?? "—"}
          </div>
          <div className="mt-1 text-xs font-semibold text-[#1BA672]">
            Across {overview?.total_active_batches ?? 0} active City-Runs (Avg {overview?.avg_orders_per_batch ?? 0}/batch)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Avg Pooled Fee / Order</span>
            <IndianRupee className="h-4 w-4 text-[#1BA672]" />
          </div>
          <div className="mt-2 tabular-nums text-3xl font-extrabold text-[#1BA672]">
            ₹{overview?.avg_delivery_cost_per_order_inr ?? 20}
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500">
            vs. ₹{overview?.solo_delivery_benchmark_inr ?? 85} Solo Waghodia benchmark
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Student Savings Unlocked</span>
            <TrendingUp className="h-4 w-4 text-[#FC8019]" />
          </div>
          <div className="mt-2 tabular-nums text-3xl font-extrabold text-[#282C3F]">
            ₹{overview?.student_savings_total_inr ?? 0}
          </div>
          <div className="mt-1 text-xs font-semibold text-[#FC8019]">
            76%–82% delivery fee compression
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>14 km Rider Trips Saved</span>
            <Bike className="h-4 w-4 text-[#282C3F]" />
          </div>
          <div className="mt-2 tabular-nums text-3xl font-extrabold text-[#282C3F]">
            {overview?.rider_trips_saved ?? 0}
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500">
            Single shuttle van vs solo bikes
          </div>
        </div>
      </div>

      {/* Middle Grid: Recharts Unit Economics Simulator + QR Token/PIN Verifier */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Interactive Recharts Simulator (2 cols) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-[#FC8019]">
                <Sliders className="h-4 w-4" />
                Swiggy Unit Economics Simulator (14.5 km Corridor)
              </div>
              <h2 className="mt-1 text-xl font-extrabold text-[#282C3F]">
                Solo vs. Pooled Contribution Margin &amp; Break-Even
              </h2>
            </div>

            <div className="rounded-xl bg-[#282C3F] px-3.5 py-2 text-right text-white">
              <div className="text-[10px] font-bold uppercase text-slate-300">
                Break-Even Threshold
              </div>
              <div className="tabular-nums text-lg font-extrabold text-[#FC8019]">
                N_break-even = {economics.nBreakEven} orders
              </div>
            </div>
          </div>

          {/* 3 Interactive Sliders */}
          <div className="mt-5 grid gap-4 rounded-xl bg-[#F2F3F7] p-4 sm:grid-cols-3">
            <div>
              <div className="flex justify-between text-xs font-bold">
                <span>Orders / Batch</span>
                <span className="tabular-nums text-[#FC8019]">{ordersPerBatch}</span>
              </div>
              <input
                type="range"
                min={10}
                max={30}
                step={1}
                value={ordersPerBatch}
                onChange={(e) => setOrdersPerBatch(Number(e.target.value))}
                className="mt-2 w-full accent-[#FC8019]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold">
                <span>Basket Size</span>
                <span className="tabular-nums text-[#FC8019]">₹{basketSizeInr}</span>
              </div>
              <input
                type="range"
                min={120}
                max={250}
                step={5}
                value={basketSizeInr}
                onChange={(e) => setBasketSizeInr(Number(e.target.value))}
                className="mt-2 w-full accent-[#FC8019]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold">
                <span>Pooled Fee</span>
                <span className="tabular-nums text-[#FC8019]">₹{pooledFeeInr}</span>
              </div>
              <input
                type="range"
                min={15}
                max={25}
                step={1}
                value={pooledFeeInr}
                onChange={(e) => setPooledFeeInr(Number(e.target.value))}
                className="mt-2 w-full accent-[#FC8019]"
              />
            </div>
          </div>

          {/* Selected Scenario Comparison Pills */}
          <div className="mt-4 flex flex-wrap gap-3 text-xs font-bold">
            <span className="rounded-xl bg-emerald-50 px-3 py-1.5 text-[#1BA672]">
              Pooled Margin ({ordersPerBatch} orders): ₹{economics.selectedPooledMargin}
            </span>
            <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-slate-600">
              Solo Equivalent Margin: ₹{economics.selectedSoloMargin}
            </span>
            <span className="rounded-xl bg-[#FFF3E8] px-3 py-1.5 text-[#FC8019]">
              Margin Lift: +₹{economics.marginLift} / run
            </span>
          </div>

          {/* Recharts BarChart */}
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={economics.chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="orders" tickFormatter={(v) => `${v} ord`} fontSize={11} />
                <YAxis tickFormatter={(v) => `₹${v}`} fontSize={11} />
                <Tooltip formatter={(value: number) => `₹${value}`} />
                <Legend />
                <ReferenceLine y={0} stroke="#282C3F" strokeDasharray="4 4" />
                <Bar dataKey="SoloMargin" name="Solo Margin (₹)" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="PooledMargin" name="Rasadhara Pooled Margin (₹)" fill="#FC8019" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Working QR Token / PIN Handover Verifier (1 col) */}
        <div className="rounded-2xl border-2 border-[#282C3F]/15 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-[#282C3F]">
            <QrCode className="h-4 w-4 text-[#FC8019]" />
            QR Token / PIN Handover Verifier
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Scan student QR or enter token + 4-digit PIN to mark crate handover collected in PostgreSQL.
          </p>

          {/* Quick Token Chips */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {overview?.pickup_tokens.slice(0, 6).map((tok) => (
              <button
                key={tok.id}
                type="button"
                onClick={() => {
                  setTokenInput(tok.token_code);
                  setPinInput(tok.handover_pin);
                }}
                className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                  tok.collected_at
                    ? "border-emerald-200 bg-emerald-50 text-[#1BA672]"
                    : tokenInput === tok.token_code
                      ? "border-[#FC8019] bg-[#FFF3E8] text-[#FC8019]"
                      : "border-slate-200 bg-[#F2F3F7] text-[#282C3F]"
                }`}
              >
                {tok.token_code} {tok.collected_at ? "✓" : ""}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              verifyMutation.mutate();
            }}
            className="mt-4 space-y-3"
          >
            <div>
              <label className="text-[11px] font-bold text-slate-500">Pickup Token Code</label>
              <input
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="#PU-TAG-08"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-[#F2F3F7] px-3 py-2 text-sm font-extrabold text-[#282C3F] focus:border-[#FC8019] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-500">4-Digit Handover PIN</label>
              <input
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="4829"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-[#F2F3F7] px-3 py-2 text-sm font-extrabold text-[#282C3F] focus:border-[#FC8019] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={verifyMutation.isPending}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1BA672] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
            >
              <PackageCheck className="h-4 w-4" />
              {verifyMutation.isPending ? "Verifying in PostgreSQL..." : "Verify & Mark Collected"}
            </button>
          </form>

          {verifyResult && (
            <div
              className={`mt-4 rounded-xl border p-3 text-xs font-semibold ${
                verifyResult.verified
                  ? "border-emerald-200 bg-emerald-50 text-[#1BA672]"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              <div className="flex items-center gap-1.5 font-extrabold">
                <CheckCircle2 className="h-4 w-4" />
                {verifyResult.verified ? "Handover Confirmed" : "Verification Failed"}
              </div>
              <p className="mt-1">{verifyResult.message}</p>
            </div>
          )}
        </div>
      </div>

      {/* Visual Dual-Compartment Thermal Crate Map (Ops Dispatch View) */}
      <ThermalCrateMap
        mode="ops"
        tokens={overview?.pickup_tokens ?? []}
        onSelectToken={(tok) => {
          setTokenInput(tok.token_code);
          setPinInput(tok.handover_pin);
        }}
      />

      {/* Live Batch Dispatch Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="text-lg font-extrabold text-[#282C3F]">
          Live Campus Batch Dispatch Table
        </h2>
        <div className="mt-4 overflow-x-auto">
          {isLoading ? (
            <div className="h-32 animate-pulse rounded-xl bg-slate-100" />
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500">
                  <th className="py-2.5 pr-4">Batch</th>
                  <th className="py-2.5 pr-4">Campus Pod</th>
                  <th className="py-2.5 pr-4">Restaurant (Area)</th>
                  <th className="py-2.5 pr-4">Fill</th>
                  <th className="py-2.5 pr-4">Pool Fee</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5">Ops Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview?.batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-3 pr-4 font-extrabold text-[#282C3F]">
                      #{b.id} • {b.run_slot}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-slate-600">{b.pod_short_name}</td>
                    <td className="py-3 pr-4 font-bold text-[#282C3F]">
                      {b.restaurant_name} ({b.distance_km} km)
                    </td>
                    <td className="py-3 pr-4 tabular-nums font-extrabold">
                      {b.current_orders} / {b.target_orders}
                    </td>
                    <td className="py-3 pr-4 tabular-nums font-extrabold text-[#1BA672]">
                      ₹{b.pooled_fee_inr}
                    </td>
                    <td className="py-3 pr-4">
                      <span className="rounded-full bg-[#FFF3E8] px-2.5 py-0.5 text-[11px] font-extrabold text-[#FC8019]">
                        {b.status}
                      </span>
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {(["PREPARING", "DISPATCHED", "AT_POD", "COMPLETED"] as BatchStatus[]).map(
                          (st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={b.status === st || advanceMutation.isPending}
                              onClick={() => advanceMutation.mutate({ batchId: b.id, status: st })}
                              className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-[#282C3F] hover:border-[#FC8019] hover:bg-[#FFF3E8] disabled:opacity-40"
                            >
                              {st}
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Boundary Audit Feed */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-extrabold text-[#282C3F]">
          PostgreSQL Audit Trail (SWIGGY_MCP vs. RASADHARA_ENGINE)
        </h3>
        <div className="mt-3 space-y-2">
          {overview?.recent_audit_logs.slice(0, 8).map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F2F3F7] px-3.5 py-2 text-xs"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-extrabold ${
                    log.layer === "SWIGGY_MCP"
                      ? "bg-[#FFF3E8] text-[#FC8019]"
                      : "bg-emerald-100 text-[#1BA672]"
                  }`}
                >
                  {log.layer}
                </span>
                <span className="font-bold text-[#282C3F]">{log.summary}</span>
              </div>
              <span className="text-[10px] font-semibold text-slate-400">
                {new Date(log.created_at).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
