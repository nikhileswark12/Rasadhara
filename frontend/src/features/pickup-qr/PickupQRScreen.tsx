import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import {
  CheckCircle2,
  KeyRound,
  MapPin,
  PackageCheck,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { api } from "../../api/client";
import {
  formatMatchedCrateLabel,
  resolveCrateFromItems,
  ThermalCrateMap,
} from "../../components/ThermalCrateMap";
import { useBatchWebSocket } from "../../hooks/useBatchWebSocket";

interface PickupQRScreenProps {
  activeBatchId: number | null;
}

export const PickupQRScreen: React.FC<PickupQRScreenProps> = ({ activeBatchId }) => {
  const batchId = activeBatchId ?? 1;
  useBatchWebSocket(batchId);

  const { data, isLoading } = useQuery({
    queryKey: ["pickup", batchId],
    queryFn: () => api.getPickupTracking(batchId),
    refetchInterval: 6000,
  });

  const { data: batchDetail } = useQuery({
    queryKey: ["batch-detail", batchId],
    queryFn: () => api.getBatchDetail(batchId),
    refetchInterval: 6000,
  });

  const [selectedTokenCode, setSelectedTokenCode] = useState<string>("#PU-TAG-08");

  useEffect(() => {
    if (data?.tokens.length) {
      const hasCurrent = data.tokens.some((t) => t.token_code === selectedTokenCode);
      if (!hasCurrent) {
        setSelectedTokenCode(data.tokens[0].token_code);
      }
    }
  }, [data, selectedTokenCode]);

  const activeToken =
    data?.tokens.find((t) => t.token_code === selectedTokenCode) || data?.tokens[0] || null;

  const activeOrderItems = batchDetail?.orders.find(
    (o) => o.id === activeToken?.pod_order_id
  )?.items;
  const resolvedCrate = resolveCrateFromItems(activeOrderItems, activeToken?.crate_label);
  const matchedCrateLabel = formatMatchedCrateLabel(resolvedCrate);

  if (isLoading || !data) {
    return <div className="h-72 animate-pulse rounded-2xl bg-white p-6" />;
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Left 3 cols: 4-Stage Ajwa-Waghodia Corridor Timeline */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF3E8] px-3 py-1 text-xs font-extrabold text-[#FC8019]">
                <Truck className="h-3.5 w-3.5" />
                Ajwa–Waghodia Corridor Tracking
              </span>
              <h1 className="mt-2 text-2xl font-extrabold text-[#282C3F]">
                {data.batch.restaurant_name} → {data.pod.drop_landmark}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                {data.batch.run_slot} • {data.batch.distance_km} km route • Status:{" "}
                <strong className="text-[#282C3F]">{data.batch.status}</strong>
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            {data.stages.map((st, idx) => (
              <div key={st.key} className="flex items-start gap-4">
                <div className="flex flex-col items-center">
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-extrabold ${
                      st.completed
                        ? "border-[#1BA672] bg-[#1BA672] text-white"
                        : st.active
                          ? "border-[#FC8019] bg-[#FFF3E8] text-[#FC8019]"
                          : "border-slate-200 bg-[#F2F3F7] text-slate-400"
                    }`}
                  >
                    {st.completed ? <CheckCircle2 className="h-4 w-4" /> : idx + 1}
                  </div>
                  {idx < data.stages.length - 1 && (
                    <div
                      className={`mt-1 h-8 w-0.5 ${
                        st.completed ? "bg-[#1BA672]" : "bg-slate-200"
                      }`}
                    />
                  )}
                </div>
                <div className="pt-1">
                  <div className="text-sm font-extrabold text-[#282C3F]">{st.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{st.subtitle}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Swiggy MCP vs Rasadhara Tracking Split */}
          <div className="mt-6 rounded-xl border border-slate-200 bg-[#F2F3F7] p-4 text-xs">
            <div className="flex items-center justify-between font-extrabold text-[#282C3F]">
              <span className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-[#FC8019]" />
                Drop Cluster: {data.pod.name}
              </span>
              <span className="rounded bg-[#FFF3E8] px-2 py-0.5 text-[10px] font-extrabold text-[#FC8019]">
                {data.mcp_trace.layer}
              </span>
            </div>
            <p className="mt-1 text-slate-600">
              Swiggy MCP tracks restaurant prep ({String(data.mcp_tracking.kitchen_state || "READY")}); Rasadhara issues segregated thermal crate tokens for hostel handover.
            </p>
          </div>
        </div>

        {/* Right 2 cols: Scannable QR Token + 4-Digit PIN + Segregated Thermal Crate Label */}
        <div className="rounded-2xl border-2 border-[#FC8019]/30 bg-white p-5 shadow-sm sm:p-6 lg:col-span-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wide text-[#FC8019]">
              Pod Pickup Pass
            </span>
            {activeToken?.collected_at ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-[#1BA672]">
                <PackageCheck className="h-3.5 w-3.5" /> Collected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-extrabold text-amber-800">
                Ready for Handover
              </span>
            )}
          </div>

          {/* Student Token Selector */}
          <div className="mt-3">
            <label className="text-[11px] font-bold text-slate-500">Select Student Token</label>
            <select
              value={activeToken?.token_code ?? ""}
              onChange={(e) => setSelectedTokenCode(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-[#F2F3F7] px-3 py-2 text-xs font-bold text-[#282C3F]"
            >
              {data.tokens.map((tok) => (
                <option key={tok.id} value={tok.token_code}>
                  {tok.token_code} — {tok.student_name} ({tok.bhawan_room})
                </option>
              ))}
            </select>
          </div>

          {activeToken && (
            <div className="mt-5 flex flex-col items-center text-center">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <QRCodeSVG
                  value={JSON.stringify({
                    token_code: activeToken.token_code,
                    qr_hash: activeToken.qr_hash,
                    batch_id: activeToken.batch_id,
                    pin: activeToken.handover_pin,
                  })}
                  size={172}
                  level="M"
                  fgColor="#282C3F"
                />
              </div>

              <div className="mt-4 tabular-nums text-2xl font-extrabold tracking-tight text-[#282C3F]">
                {activeToken.token_code}
              </div>
              <div className="text-xs font-semibold text-slate-500">
                {activeToken.student_name} • {activeToken.bhawan_room}
              </div>

              <div className="mt-4 grid w-full grid-cols-2 gap-3 text-left">
                <div className="rounded-xl bg-[#F2F3F7] p-3">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                    <KeyRound className="h-3.5 w-3.5 text-[#FC8019]" />
                    4-Digit PIN
                  </div>
                  <div className="mt-1 tabular-nums text-xl font-extrabold text-[#282C3F]">
                    {activeToken.handover_pin}
                  </div>
                </div>

                <div className="rounded-xl bg-emerald-50 p-3">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-[#1BA672]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Matched Crate
                  </div>
                  <div className="mt-1 text-xs font-extrabold text-[#282C3F]">
                    {matchedCrateLabel}
                  </div>
                </div>
              </div>

              {activeToken.collected_at && (
                <div className="mt-3 w-full rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-bold text-[#1BA672]">
                  Verified &amp; Collected at {new Date(activeToken.collected_at).toLocaleTimeString()}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Visual Dual-Compartment Thermal Crate Map (Student View) */}
      <ThermalCrateMap
        mode="student"
        tokens={data.tokens}
        activeToken={activeToken}
        activeOrderItems={activeOrderItems}
        onSelectToken={(tok) => setSelectedTokenCode(tok.token_code)}
      />
    </div>
  );
};
