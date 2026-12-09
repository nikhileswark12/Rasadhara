import type {
  AIDiscoverResponse,
  BatchDetail,
  BatchStatus,
  BatchSummary,
  CampusPod,
  DietaryTag,
  MCPTraceEntry,
  OpsOverviewResponse,
  PickupToken,
  PickupTrackingResponse,
  PickupVerifyResponse,
  PodOrder,
  RestaurantMenuResponse,
} from "./types";

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      detail = body.detail || detail;
    } catch {
      // ignore parse failure
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getPods: () => apiFetch<CampusPod[]>("/api/pods"),
  getBatches: (podCode?: string) =>
    apiFetch<BatchSummary[]>(podCode ? `/api/batches?pod_code=${encodeURIComponent(podCode)}` : "/api/batches"),
  getBatchDetail: (batchId: number) => apiFetch<BatchDetail>(`/api/batches/${batchId}`),
  getRestaurantMenu: (restaurantId: string) =>
    apiFetch<RestaurantMenuResponse>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`),
  joinBatch: (
    batchId: number,
    payload: {
      student_name: string;
      bhawan_room: string;
      items: { mcp_item_id: string; quantity: number }[];
    }
  ) =>
    apiFetch<{ batch: BatchSummary; order: PodOrder; pickup_token: PickupToken; traces: MCPTraceEntry[] }>(
      `/api/batches/${batchId}/join`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  simulateNeighborOrder: (batchId: number) =>
    apiFetch<{ batch: BatchSummary; order: PodOrder; pickup_token: PickupToken; traces: MCPTraceEntry[] }>(
      `/api/batches/${batchId}/simulate-neighbor`,
      { method: "POST" }
    ),
  triggerFallback: (
    batchId: number,
    payload: { strategy: "EXTEND_10M" | "MERGE_POD" | "CANCEL_REFUND"; target_batch_id?: number; reason?: string }
  ) =>
    apiFetch<{ batch: BatchSummary; affected_orders: number; message: string; traces: MCPTraceEntry[] }>(
      `/api/batches/${batchId}/fallback`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  sendUpiSplit: (orderId: number) =>
    apiFetch<PodOrder>(`/api/orders/${orderId}/upi-split`, { method: "POST" }),
  markOrderPaid: (orderId: number) =>
    apiFetch<PodOrder>(`/api/orders/${orderId}/mark-paid`, { method: "POST" }),
  aiDiscover: (payload: {
    prompt: string;
    pod_code?: string;
    max_budget_per_person_inr?: number;
    dietary_tags?: DietaryTag[];
  }) =>
    apiFetch<AIDiscoverResponse>("/api/ai/discover", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getPickupTracking: (batchId: number) =>
    apiFetch<PickupTrackingResponse>(`/api/pickup/${batchId}`),
  verifyPickup: (payload: { token_code?: string; handover_pin?: string; qr_hash?: string }) =>
    apiFetch<PickupVerifyResponse>("/api/pickup/verify", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getOpsOverview: () => apiFetch<OpsOverviewResponse>("/api/ops/overview"),
  advanceBatchStatus: (batchId: number, status: BatchStatus) =>
    apiFetch<BatchSummary>(`/api/ops/batches/${batchId}/status`, {
      method: "POST",
      body: JSON.stringify({ status }),
    }),
};
