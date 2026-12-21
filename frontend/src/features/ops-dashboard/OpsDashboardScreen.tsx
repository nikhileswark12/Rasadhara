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
import { useBatchWebSocket } from "../../hooks/useBatchWebSocket";
import { useTheme } from "../../hooks/useTheme";

export const OpsDashboardScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const { isDark } = useTheme();
  const [crateBatchId, setCrateBatchId] = useState(1);
  useBatchWebSocket(crateBatchId);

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

  const { data: cratesData } = useQuery({
    queryKey: ["batch-crates", crateBatchId],
    queryFn: () => api.getBatchCrates(crateBatchId),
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
      if (res.batch_id) {
        setCrateBatchId(res.batch_id);
      }
      queryClient.invalidateQueries({ queryKey: ["ops-overview"] });
      queryClient.invalidateQueries({ queryKey: ["pickup"] });
      queryClient.invalidateQueries({ queryKey: ["batch-detail"] });
      queryClient.invalidateQueries({ queryKey: ["batch-crates"] });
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
      {/* Deep-Slate Command-Centre Header Banner */}
      <div className="rounded-2xl border border-slate-700/60 bg-[#282C3F] p-5 text-white shadow-md dark:border-[#2A2F3D] dark:bg-[#1A1D24] sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-extrabold text-emerald-300">
              <span className="relative flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#1BA672] opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#1BA672]" />
              </span>
              LIVE • {overview?.total_active_batches ?? 4} Active Runs • Vadodara–Waghodia Corridor
            </div>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-white">
              Swiggy Food for Thought 2.0 — Corridor Command Centre
            </h1>
            <p className="mt-1 text-xs text-slate-300 dark:text-gray-400">
              Real-time hostel pod batch pooling, segregated thermal crate compliance, and unit-economics monitoring.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center sm:gap-3">
            <div className="rounded-xl bg-white/10 px-3 py-2 dark:bg-[#222631]">
              <div className="text-[10px] font-bold uppercase text-slate-300 dark:text-gray-400">Corridor</div>
              <div className="mt-0.5 tabular-nums text-sm font-extrabold text-[#FC8019]">
                12–18 km
              </div>
            </div>
            <div className="rounded-xl bg-white/10 px-3 py-2 dark:bg-[#222631]">
              <div className="text-[10px] font-bold uppercase text-slate-300 dark:text-gray-400">Thermal</div>
              <div className="mt-0.5 tabular-nums text-sm font-extrabold text-[#22C58B]">
                &gt;60°C Safe
              </div>
            </div>
            <div className="rounded-xl bg-white/10 px-3 py-2 dark:bg-[#222631]">
              <div className="text-[10px] font-bold uppercase text-slate-300 dark:text-gray-400">Break-Even</div>
              <div className="mt-0.5 tabular-nums text-sm font-extrabold text-white">
                {economics.nBreakEven} orders
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards with Left-Border Accents & Trend Pills */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-[#FC8019] bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:border-l-[#FC8019] dark:bg-[#1A1D24]">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-gray-400">
            <span>Pooled Campus Orders</span>
            <Activity className="h-4 w-4 text-[#FC8019]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="tabular-nums text-3xl font-extrabold text-[#282C3F] dark:text-gray-100">
              {overview?.total_pooled_orders ?? "—"}
            </span>
            <span className="rounded-full bg-[#FFF3E8] px-2 py-0.5 text-[10px] font-extrabold text-[#FC8019] dark:bg-[#FC8019]/15">
              +28% vs solo
            </span>
          </div>
          <div className="mt-1 text-xs font-semibold text-[#1BA672] dark:text-[#22C58B]">
            Across {overview?.total_active_batches ?? 0} active City-Runs (Avg {overview?.avg_orders_per_batch ?? 0}/batch)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-[#1BA672] bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:border-l-[#1BA672] dark:bg-[#1A1D24]">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-gray-400">
            <span>Avg Pooled Fee / Order</span>
            <IndianRupee className="h-4 w-4 text-[#1BA672] dark:text-[#22C58B]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="tabular-nums text-3xl font-extrabold text-[#1BA672] dark:text-[#22C58B]">
              ₹{overview?.avg_delivery_cost_per_order_inr ?? 20}
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]">
              &gt;60°C compliant
            </span>
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500 dark:text-gray-400">
            vs. ₹{overview?.solo_delivery_benchmark_inr ?? 85} Solo Waghodia benchmark
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-[#FC8019] bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:border-l-[#FC8019] dark:bg-[#1A1D24]">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-gray-400">
            <span>Student Savings Unlocked</span>
            <TrendingUp className="h-4 w-4 text-[#FC8019]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="tabular-nums text-3xl font-extrabold text-[#282C3F] dark:text-gray-100">
              ₹{overview?.student_savings_total_inr ?? 0}
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]">
              76%–82% saved
            </span>
          </div>
          <div className="mt-1 text-xs font-semibold text-[#FC8019]">
            Distance fee compression active
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 border-l-4 border-l-[#282C3F] bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:border-l-slate-400 dark:bg-[#1A1D24]">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-gray-400">
            <span>14 km Rider Trips Saved</span>
            <Bike className="h-4 w-4 text-[#282C3F] dark:text-gray-200" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="tabular-nums text-3xl font-extrabold text-[#282C3F] dark:text-gray-100">
              {overview?.rider_trips_saved ?? 0}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold text-[#282C3F] dark:bg-[#222631] dark:text-gray-200">
              Shuttle Fleet
            </span>
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500 dark:text-gray-400">
            Single shuttle van vs solo bikes
          </div>
        </div>
      </div>

      {/* Middle Grid: Recharts Unit Economics Simulator + QR Token/PIN Verifier */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Interactive Recharts Simulator (2 cols) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24] sm:p-6 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-[#FC8019]">
                <Sliders className="h-4 w-4" />
                Swiggy Unit Economics Simulator (14.5 km Corridor)
              </div>
              <h2 className="mt-1 text-xl font-extrabold text-[#282C3F] dark:text-gray-100">
                Solo vs. Pooled Contribution Margin &amp; Break-Even
              </h2>
            </div>

            <div className="rounded-xl bg-[#282C3F] px-3.5 py-2 text-right text-white dark:bg-[#222631]">
              <div className="text-[10px] font-bold uppercase text-slate-300 dark:text-gray-400">
                Break-Even Threshold
              </div>
              <div className="tabular-nums text-lg font-extrabold text-[#FC8019]">
                N_break-even = {economics.nBreakEven} orders
              </div>
            </div>
          </div>

          {/* 3 Interactive Sliders */}
          <div className="mt-5 grid gap-4 rounded-xl bg-[#F2F3F7] p-4 dark:bg-[#222631] sm:grid-cols-3">
            <div>
              <div className="flex justify-between text-xs font-bold dark:text-gray-200">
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
              <div className="flex justify-between text-xs font-bold dark:text-gray-200">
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
              <div className="flex justify-between text-xs font-bold dark:text-gray-200">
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
            <span className="rounded-xl bg-emerald-50 px-3 py-1.5 text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]">
              Pooled Margin ({ordersPerBatch} orders): ₹{economics.selectedPooledMargin}
            </span>
            <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-slate-600 dark:bg-[#222631] dark:text-gray-300">
              Solo Equivalent Margin: ₹{economics.selectedSoloMargin}
            </span>
            <span className="rounded-xl bg-[#FFF3E8] px-3 py-1.5 text-[#FC8019] dark:bg-[#FC8019]/15">
              Margin Lift: +₹{economics.marginLift} / run
            </span>
          </div>

          {/* Recharts BarChart with Dark-Mode & Dark-Slate Tooltip */}
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={economics.chartData}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? "#2A2F3D" : "#E2E8F0"}
                />
                <XAxis
                  dataKey="orders"
                  tickFormatter={(v) => `${v} ord`}
                  fontSize={11}
                  tick={{ fill: isDark ? "#9CA3AF" : "#475569" }}
                  axisLine={{ stroke: isDark ? "#2A2F3D" : "#CBD5E1" }}
                />
                <YAxis
                  tickFormatter={(v) => `₹${v}`}
                  fontSize={11}
                  tick={{ fill: isDark ? "#9CA3AF" : "#475569" }}
                  axisLine={{ stroke: isDark ? "#2A2F3D" : "#CBD5E1" }}
                />
                <Tooltip
                  cursor={{ fill: isDark ? "rgba(255,255,255,0.04)" : "rgba(15,23,42,0.04)" }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    const soloVal = Number(
                      payload.find((p) => p.dataKey === "SoloMargin")?.value ?? 0
                    );
                    const pooledVal = Number(
                      payload.find((p) => p.dataKey === "PooledMargin")?.value ?? 0
                    );
                    const delta = pooledVal - soloVal;
                    return (
                      <div className="rounded-xl border border-slate-700 bg-[#282C3F] p-3 text-xs text-white shadow-xl dark:border-[#2A2F3D] dark:bg-[#0F1117]">
                        <div className="font-extrabold text-[#FC8019]">
                          Batch Size: {label} orders
                        </div>
                        <div className="mt-1.5 space-y-1 tabular-nums">
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-300">Pooled Margin:</span>
                            <span className="font-extrabold text-emerald-400">
                              ₹{pooledVal.toLocaleString("en-IN")}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-300">Solo Margin:</span>
                            <span className="font-bold text-slate-200">
                              ₹{soloVal.toLocaleString("en-IN")}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 border-t border-slate-700 pt-1">
                            <span className="text-slate-300">Margin Delta:</span>
                            <span className="font-extrabold text-[#FC8019]">
                              {delta >= 0 ? "+" : ""}₹{delta.toLocaleString("en-IN")}
                            </span>
                          </div>
                          <div className="text-[10px] font-semibold text-slate-400">
                            Break-even threshold: N = {economics.nBreakEven} orders
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ color: isDark ? "#D1D5DB" : "#282C3F", fontSize: 12 }} />
                <ReferenceLine y={0} stroke={isDark ? "#4B5563" : "#282C3F"} strokeDasharray="4 4" />
                <Bar
                  dataKey="SoloMargin"
                  name="Solo Margin (₹)"
                  fill={isDark ? "#64748B" : "#94A3B8"}
                  radius={[4, 4, 0, 0]}
                />
                <Bar dataKey="PooledMargin" name="Rasadhara Pooled Margin (₹)" fill="#FC8019" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Working QR Token / PIN Handover Verifier (1 col) */}
        <div className="rounded-2xl border-2 border-[#282C3F]/15 bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24] sm:p-6">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-[#282C3F] dark:text-gray-100">
            <QrCode className="h-4 w-4 text-[#FC8019]" />
            QR Token / PIN Handover Verifier
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-gray-400">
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
                    ? "border-emerald-200 bg-emerald-50 text-[#1BA672] dark:border-[#1BA672]/35 dark:bg-[#1BA672]/15 dark:text-[#22C58B]"
                    : tokenInput === tok.token_code
                      ? "border-[#FC8019] bg-[#FFF3E8] text-[#FC8019] dark:bg-[#FC8019]/15"
                      : "border-slate-200 bg-[#F2F3F7] text-[#282C3F] dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-200"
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
              <label className="text-[11px] font-bold text-slate-500 dark:text-gray-400">Pickup Token Code</label>
              <input
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="#PU-TAG-08"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-[#F2F3F7] px-3 py-2 text-sm font-extrabold text-[#282C3F] focus:border-[#FC8019] focus:bg-white focus:outline-none dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-100 dark:focus:bg-[#222631]"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-500 dark:text-gray-400">4-Digit Handover PIN</label>
              <input
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="4829"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-[#F2F3F7] px-3 py-2 text-sm font-extrabold text-[#282C3F] focus:border-[#FC8019] focus:bg-white focus:outline-none dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-100 dark:focus:bg-[#222631]"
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
                  ? "border-emerald-200 bg-emerald-50 text-[#1BA672] dark:border-[#1BA672]/35 dark:bg-[#1BA672]/15 dark:text-[#22C58B]"
                  : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300"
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
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold text-slate-500 dark:text-gray-400">
            Inspect Batch Crates:
          </span>
          {(overview?.batches ?? []).map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setCrateBatchId(b.id)}
              className={`rounded-xl border px-3 py-1 text-xs font-bold transition ${
                b.id === crateBatchId
                  ? "border-[#FC8019] bg-[#FFF3E8] text-[#FC8019] dark:bg-[#FC8019]/15"
                  : "border-slate-200 bg-white text-[#282C3F] hover:bg-slate-50 dark:border-[#2A2F3D] dark:bg-[#1A1D24] dark:text-gray-200"
              }`}
            >
              #{b.id} {b.restaurant_name.split(" ")[0]}
            </button>
          ))}
        </div>
        <ThermalCrateMap
          mode="ops"
          tokens={cratesData?.tokens ?? overview?.pickup_tokens ?? []}
          crates={cratesData}
          onSelectToken={(tok) => {
            setTokenInput(tok.token_code);
            setPinInput(tok.handover_pin);
          }}
        />
      </div>

      {/* Live Batch Dispatch Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24] sm:p-6">
        <h2 className="text-lg font-extrabold text-[#282C3F] dark:text-gray-100">
          Live Campus Batch Dispatch Table
        </h2>
        <div className="mt-4 overflow-x-auto">
          {isLoading ? (
            <div className="h-32 animate-pulse rounded-xl bg-slate-100 dark:bg-[#222631]" />
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500 dark:border-[#2A2F3D] dark:text-gray-400">
                  <th className="py-2.5 pr-4">Batch</th>
                  <th className="py-2.5 pr-4">Campus Pod</th>
                  <th className="py-2.5 pr-4">Restaurant (Area)</th>
                  <th className="py-2.5 pr-4">Fill</th>
                  <th className="py-2.5 pr-4">Pool Fee</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5">Ops Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#2A2F3D]">
                {overview?.batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-[#222631]/60">
                    <td className="py-3 pr-4 font-extrabold text-[#282C3F] dark:text-gray-100">
                      #{b.id} • {b.run_slot}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-slate-600 dark:text-gray-400">{b.pod_short_name}</td>
                    <td className="py-3 pr-4 font-bold text-[#282C3F] dark:text-gray-200">
                      {b.restaurant_name} ({b.distance_km} km)
                    </td>
                    <td className="py-3 pr-4 tabular-nums font-extrabold dark:text-gray-100">
                      {b.current_orders} / {b.target_orders}
                    </td>
                    <td className="py-3 pr-4 tabular-nums font-extrabold text-[#1BA672] dark:text-[#22C58B]">
                      ₹{b.pooled_fee_inr}
                    </td>
                    <td className="py-3 pr-4">
                      <span className="rounded-full bg-[#FFF3E8] px-2.5 py-0.5 text-[11px] font-extrabold text-[#FC8019] dark:bg-[#FC8019]/15">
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
                              className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-[#282C3F] hover:border-[#FC8019] hover:bg-[#FFF3E8] disabled:opacity-40 dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-200 dark:hover:border-[#FC8019] dark:hover:bg-[#FC8019]/15"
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
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24]">
        <h3 className="text-sm font-extrabold text-[#282C3F] dark:text-gray-100">
          PostgreSQL Audit Trail (SWIGGY_MCP vs. RASADHARA_ENGINE)
        </h3>
        <div className="mt-3 space-y-2">
          {overview?.recent_audit_logs.slice(0, 8).map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F2F3F7] px-3.5 py-2 text-xs dark:bg-[#222631]"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-extrabold ${
                    log.layer === "SWIGGY_MCP"
                      ? "bg-[#FFF3E8] text-[#FC8019] dark:bg-[#FC8019]/15"
                      : "bg-emerald-100 text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]"
                  }`}
                >
                  {log.layer}
                </span>
                <span className="font-bold text-[#282C3F] dark:text-gray-200">{log.summary}</span>
              </div>
              <span className="text-[10px] font-semibold text-slate-400 dark:text-gray-500">
                {new Date(log.created_at).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
