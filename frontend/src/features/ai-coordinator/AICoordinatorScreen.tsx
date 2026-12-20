import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  Code2,
  Cpu,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { api } from "../../api/client";
import type { AIDiscoverResponse, DietaryTag, LocalCartItem } from "../../api/types";
import { DietaryMark } from "../../components/DietaryBadge";
import { SwiggyAddStepper } from "../../components/SwiggyAddStepper";

interface AICoordinatorScreenProps {
  selectedPodCode: string;
  onSelectBatch: (batchId: number) => void;
  cartItems: LocalCartItem[];
  onAddToCart: (item: Omit<LocalCartItem, "quantity">) => void;
  onUpdateCartQty: (mcpItemId: string, batchId: number, delta: number) => void;
}

const QUICK_PROMPTS = [
  "Find high-protein non-veg bowls or biryani under ₹180 for 3 roommates",
  "Sattvik Jain thali or khichdi under ₹175 for 2 roommates",
  "North-East momos or thukpa under ₹170 for 4 hostel friends",
  "Late night pizza or pasta under ₹185 for 2",
];

const DIETARY_OPTIONS: { tag: DietaryTag; label: string }[] = [
  { tag: "PURE_VEG", label: "Pure Veg" },
  { tag: "JAIN", label: "Jain" },
  { tag: "NON_VEG", label: "Non-Veg" },
  { tag: "HALAL", label: "Halal" },
  { tag: "NORTH_EAST", label: "North-East" },
];

export const AICoordinatorScreen: React.FC<AICoordinatorScreenProps> = ({
  selectedPodCode,
  onSelectBatch,
  cartItems,
  onAddToCart,
  onUpdateCartQty,
}) => {
  const [prompt, setPrompt] = useState(QUICK_PROMPTS[0]);
  const [budget, setBudget] = useState(180);
  const [selectedTags, setSelectedTags] = useState<DietaryTag[]>([]);
  const [traceOpen, setTraceOpen] = useState(false);
  const [result, setResult] = useState<AIDiscoverResponse | null>(null);

  const discoverMutation = useMutation({
    mutationFn: (overridePrompt?: string) =>
      api.aiDiscover({
        prompt: overridePrompt ?? prompt,
        pod_code: selectedPodCode,
        max_budget_per_person_inr: budget,
        dietary_tags: selectedTags.length ? selectedTags : undefined,
      }),
    onSuccess: (data) => {
      setResult(data);
    },
  });

  const toggleTag = (tag: DietaryTag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const getCartQty = (mcpItemId: string, batchId: number) =>
    cartItems.find((c) => c.mcp_item_id === mcpItemId && c.batch_id === batchId)?.quantity ?? 0;

  return (
    <div className="space-y-6">
      {/* Prompt & Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF3E8] px-3 py-1 text-xs font-extrabold text-[#FC8019] dark:bg-[#FC8019]/15">
              <Sparkles className="h-3.5 w-3.5" />
              AI Meal Coordinator • Swiggy MCP + Python Split Engine
            </span>
            <h1 className="mt-2 text-2xl font-extrabold text-[#282C3F] dark:text-gray-100">
              Find Budget-Split Campus Combos
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-gray-400">
              Natural language parsed into strict Pydantic filters; Swiggy MCP supplies menus; all rupee splits &amp; eligibility run deterministically in Python.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            discoverMutation.mutate(prompt);
          }}
          className="mt-4 flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400 dark:text-gray-500" />
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g., Find high-protein non-veg bowls or biryani under ₹180 for 3 roommates"
              className="w-full rounded-xl border border-slate-200 bg-[#F2F3F7] py-3 pl-10 pr-4 text-sm font-semibold text-[#282C3F] focus:border-[#FC8019] focus:bg-white focus:outline-none dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-100 dark:placeholder:text-gray-500 dark:focus:bg-[#222631]"
            />
          </div>
          <button
            type="submit"
            disabled={discoverMutation.isPending}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#FC8019] px-6 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#E56D0A] disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {discoverMutation.isPending ? "Discovering..." : "Discover Combos"}
          </button>
        </form>

        {/* Quick Prompt Chips */}
        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => {
                setPrompt(qp);
                discoverMutation.mutate(qp);
              }}
              className="rounded-full border border-slate-200 bg-[#F2F3F7] px-3 py-1 text-[11px] font-semibold text-[#282C3F] transition hover:border-[#FC8019] hover:bg-[#FFF3E8] dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-200 dark:hover:border-[#FC8019] dark:hover:bg-[#FC8019]/15"
            >
              {qp}
            </button>
          ))}
        </div>

        {/* Dietary Chips & Budget Slider */}
        <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 dark:border-[#2A2F3D] md:grid-cols-2">
          <div>
            <div className="mb-2 text-xs font-bold text-slate-500 dark:text-gray-400">Dietary Preference Chips</div>
            <div className="flex flex-wrap gap-2">
              {DIETARY_OPTIONS.map((opt) => {
                const active = selectedTags.includes(opt.tag);
                return (
                  <button
                    key={opt.tag}
                    type="button"
                    onClick={() => toggleTag(opt.tag)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? "border-[#1BA672] bg-emerald-50 text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#2A2F3D] dark:bg-[#222631] dark:text-gray-300 dark:hover:bg-[#2A2F3D]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-xs font-bold">
              <span className="text-slate-500 dark:text-gray-400">Max Budget / Person (incl. pooled delivery)</span>
              <span className="tabular-nums text-sm font-extrabold text-[#FC8019]">₹{budget}</span>
            </div>
            <input
              type="range"
              min={120}
              max={300}
              step={5}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="w-full accent-[#FC8019]"
            />
            <div className="mt-1 flex justify-between text-[11px] font-medium text-slate-400 dark:text-gray-500">
              <span>₹120</span>
              <span>₹200</span>
              <span>₹300</span>
            </div>
          </div>
        </div>
      </div>

      {/* Parsed Structured Filters + Recommendations */}
      {result && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-xs dark:border-[#2A2F3D] dark:bg-[#1A1D24]">
            <div className="flex flex-wrap items-center gap-2">
              <Cpu className="h-4 w-4 text-[#FC8019]" />
              <span className="font-extrabold text-[#282C3F] dark:text-gray-100">Parsed Filters:</span>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-bold dark:bg-[#222631] dark:text-gray-200">
                Group: {result.filters.group_size}
              </span>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-bold dark:bg-[#222631] dark:text-gray-200">
                Max: ₹{result.filters.max_budget_per_person_inr}/person
              </span>
              {result.filters.dietary_tags.map((t) => (
                <DietaryMark key={t} tag={t} />
              ))}
            </div>
            <span className="rounded-full bg-[#282C3F] px-2.5 py-1 text-[10px] font-bold text-white dark:bg-[#222631]">
              {result.filters.parser_mode} + PYTHON_SPLIT
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {result.recommendations.map((rec, idx) => {
              const targetBatchId = rec.batch_id ?? 1;
              const qty = getCartQty(rec.item.mcp_item_id, targetBatchId);
              return (
                <div
                  key={`${rec.restaurant_id}-${rec.item.mcp_item_id}-${idx}`}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-[#2A2F3D] dark:bg-[#1A1D24]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-bold uppercase text-[#FC8019]">
                          {rec.restaurant_name} • {rec.distance_km} km
                        </span>
                        <h3 className="mt-1 text-base font-extrabold text-[#282C3F] dark:text-gray-100">
                          {rec.item.item_name}
                        </h3>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          rec.within_budget
                            ? "bg-emerald-50 text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]"
                            : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                        }`}
                      >
                        {rec.within_budget ? "Within Budget" : "Slightly Over"}
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <DietaryMark tag={rec.item.dietary_tag} />
                      {rec.item.protein_g && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-[#282C3F] dark:bg-[#222631] dark:text-gray-200">
                          {rec.item.protein_g}g protein
                        </span>
                      )}
                    </div>

                    <p className="mt-3 text-xs font-medium text-slate-600 dark:text-gray-400">{rec.match_reason}</p>
                  </div>

                  <div className="mt-4 border-t border-slate-100 pt-3 dark:border-[#2A2F3D]">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-gray-400">
                          Total / Person (₹{rec.item.unit_price_inr} + ₹{rec.delivery_share_per_person_inr})
                        </div>
                        <div className="tabular-nums text-xl font-extrabold text-[#282C3F] dark:text-gray-100">
                          ₹{rec.total_per_person_inr}
                          <span className="ml-2 text-xs font-semibold text-slate-400 line-through dark:text-gray-500">
                            ₹{rec.solo_total_per_person_inr}
                          </span>
                        </div>
                        <span className="mt-0.5 inline-block rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-[#1BA672] dark:bg-[#1BA672]/15 dark:text-[#22C58B]">
                          Save ₹{rec.savings_per_person_inr}
                        </span>
                      </div>

                      <SwiggyAddStepper
                        quantity={qty}
                        disabled={!rec.batch_id || !rec.batch_eligible}
                        onAdd={() => {
                          if (!rec.batch_id) return;
                          onSelectBatch(rec.batch_id);
                          onAddToCart({
                            mcp_item_id: rec.item.mcp_item_id,
                            item_name: rec.item.item_name,
                            unit_price_inr: rec.item.unit_price_inr,
                            dietary_tag: rec.item.dietary_tag,
                            batch_id: rec.batch_id,
                            restaurant_id: rec.restaurant_id,
                            restaurant_name: rec.restaurant_name,
                            pooled_fee_inr: rec.pooled_fee_inr,
                            solo_fee_inr: rec.solo_fee_inr,
                          });
                        }}
                        onIncrement={() => onUpdateCartQty(rec.item.mcp_item_id, targetBatchId, 1)}
                        onDecrement={() => onUpdateCartQty(rec.item.mcp_item_id, targetBatchId, -1)}
                      />
                    </div>

                    <div className="mt-2.5 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-gray-400">
                      <span>
                        {rec.run_slot} ({rec.current_orders}/{rec.target_orders})
                      </span>
                      {result.filters.group_size > 1 && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          Group food: ₹{rec.food_total_for_group_inr}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Collapsible Swiggy MCP vs Rasadhara Engine Live Tool Trace JSON Drawer */}
          <div className="rounded-2xl border border-slate-200 bg-[#282C3F] text-white shadow-sm dark:border-[#2A2F3D] dark:bg-[#1A1D24]">
            <button
              type="button"
              onClick={() => setTraceOpen((o) => !o)}
              className="flex w-full items-center justify-between px-5 py-3.5 text-left"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                <Code2 className="h-4 w-4 text-[#FC8019]" />
                <span>Swiggy MCP vs. Rasadhara Live Tool Trace ({result.mcp_traces.length} calls)</span>
                <span className="rounded bg-[#FC8019] px-2 py-0.5 text-[10px] text-white">
                  SWIGGY_MCP: {result.mcp_traces.filter((t) => t.layer === "SWIGGY_MCP").length}
                </span>
                <span className="rounded bg-[#1BA672] px-2 py-0.5 text-[10px] text-white">
                  RASADHARA_ENGINE: {result.mcp_traces.filter((t) => t.layer === "RASADHARA_ENGINE").length}
                </span>
              </div>
              {traceOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {traceOpen && (
              <div className="space-y-3 border-t border-slate-700 px-5 py-4">
                {result.mcp_traces.map((trace, i) => {
                  const isMcp = trace.layer === "SWIGGY_MCP";
                  return (
                    <div
                      key={`${trace.tool}-${i}`}
                      className={`rounded-xl border p-3.5 ${
                        isMcp
                          ? "border-[#FC8019]/50 bg-slate-900/90"
                          : "border-[#1BA672]/50 bg-emerald-950/35"
                      }`}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-extrabold text-white ${
                              isMcp ? "bg-[#FC8019]" : "bg-[#1BA672]"
                            }`}
                          >
                            {trace.layer}
                          </span>
                          <span className="text-white">{trace.tool}</span>
                          <span className="text-slate-400">({trace.provider})</span>
                        </div>
                        <span className="text-slate-300">
                          {trace.status} • {trace.latency_ms} ms
                        </span>
                      </div>
                      <pre className="max-h-52 overflow-auto rounded-lg bg-black/40 p-3 text-[11px] leading-relaxed text-emerald-300">
                        {JSON.stringify(trace, null, 2)}
                      </pre>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
