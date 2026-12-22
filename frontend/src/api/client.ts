import { demoApi } from "./demoStore";
import type {
  AIDiscoverResponse,
  BatchCratesResponse,
  BatchDetail,
  BatchStatus,
  BatchSummary,
  CampusPod,
  DietaryTag,
  MCPStatusResponse,
  MCPTraceEntry,
  OpsOverviewResponse,
  PickupToken,
  PickupTrackingResponse,
  PickupVerifyResponse,
  PodOrder,
  RestaurantMenuResponse,
  RewardsToggleResponse,
} from "./types";

const RAW_API_URL = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");
const SHOULD_TRY_LIVE = Boolean(RAW_API_URL) || import.meta.env.DEV;
const COLD_START_BANNER_DELAY_MS = 3000;
const REQUEST_TIMEOUT_MS = 20000;

let demoMode = !SHOULD_TRY_LIVE;
let mcpStatusPromise: Promise<MCPStatusResponse> | null = null;
let wakingBackend = false;
let activeWakeCount = 0;
const demoListeners = new Set<(active: boolean) => void>();
const wakingListeners = new Set<(waking: boolean) => void>();

export function isDemoModeActive(): boolean {
  return demoMode;
}

export function subscribeDemoMode(listener: (active: boolean) => void): () => void {
  demoListeners.add(listener);
  return () => {
    demoListeners.delete(listener);
  };
}

export function isBackendWaking(): boolean {
  return wakingBackend;
}

export function subscribeBackendWaking(listener: (waking: boolean) => void): () => void {
  wakingListeners.add(listener);
  return () => {
    wakingListeners.delete(listener);
  };
}

function updateBackendWaking(next: boolean): void {
  if (wakingBackend !== next) {
    wakingBackend = next;
    wakingListeners.forEach((fn) => fn(next));
  }
}

function activateDemoMode(): void {
  if (!demoMode) {
    demoMode = true;
    demoListeners.forEach((fn) => fn(true));
  }
}

export function getApiBaseUrl(): string {
  return RAW_API_URL;
}

export function canConnectLiveMcp(): boolean {
  if (demoMode || !SHOULD_TRY_LIVE) return false;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (!RAW_API_URL && host !== "localhost" && host !== "127.0.0.1") {
      return false;
    }
  }
  return true;
}

export function getMcpAuthStartUrl(): string {
  return `${RAW_API_URL}/api/mcp/auth/start`;
}

export function getWebSocketUrl(batchId: number): string | null {
  if (demoMode || !SHOULD_TRY_LIVE) return null;
  if (RAW_API_URL) {
    const wsBase = RAW_API_URL.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
    return `${wsBase}/ws/batches/${batchId}`;
  }
  if (typeof window === "undefined") return null;
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/batches/${batchId}`;
}

async function apiFetchWithFallback<T>(
  path: string,
  fallbackFn: () => T,
  init?: RequestInit
): Promise<T> {
  if (demoMode || !SHOULD_TRY_LIVE) {
    activateDemoMode();
    return fallbackFn();
  }

  const controller = new AbortController();
  let wakeTriggered = false;
  const wakeTimer = setTimeout(() => {
    wakeTriggered = true;
    activeWakeCount += 1;
    updateBackendWaking(true);
  }, COLD_START_BANNER_DELAY_MS);
  const timeoutTimer = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`${RAW_API_URL}${path}`, {
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
      signal: controller.signal,
      ...init,
    });

    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      activateDemoMode();
      return fallbackFn();
    }

    if (!res.ok) {
      if (res.status >= 500 || res.status === 404) {
        activateDemoMode();
        return fallbackFn();
      }
      let detail = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        detail = body.detail || detail;
      } catch {
        // ignore parse failure
      }
      throw new Error(detail);
    }

    return (await res.json()) as T;
  } catch (err) {
    if (
      (err instanceof DOMException && err.name === "AbortError") ||
      (err instanceof Error && err.name === "AbortError") ||
      err instanceof TypeError ||
      (err instanceof Error && err.message.startsWith("Failed to fetch")) ||
      err instanceof SyntaxError
    ) {
      activateDemoMode();
      return fallbackFn();
    }
    throw err;
  } finally {
    clearTimeout(wakeTimer);
    clearTimeout(timeoutTimer);
    if (wakeTriggered) {
      activeWakeCount = Math.max(0, activeWakeCount - 1);
      if (activeWakeCount === 0) {
        updateBackendWaking(false);
      }
    }
  }
}

export const api = {
  getPods: () => apiFetchWithFallback<CampusPod[]>("/api/pods", () => demoApi.getPods()),
  getBatches: (podCode?: string) =>
    apiFetchWithFallback<BatchSummary[]>(
      podCode ? `/api/batches?pod_code=${encodeURIComponent(podCode)}` : "/api/batches",
      () => demoApi.getBatches(podCode)
    ),
  getBatchDetail: (batchId: number) =>
    apiFetchWithFallback<BatchDetail>(
      `/api/batches/${batchId}`,
      () => demoApi.getBatchDetail(batchId)
    ),
  getBatchCrates: (batchId: number) =>
    apiFetchWithFallback<BatchCratesResponse>(
      `/api/batches/${batchId}/crates`,
      () => demoApi.getBatchCrates(batchId)
    ),
  getRestaurantMenu: (restaurantId: string) =>
    apiFetchWithFallback<RestaurantMenuResponse>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`,
      () => demoApi.getRestaurantMenu(restaurantId)
    ),
  getLiveMcpRestaurantMenu: (restaurantId: string) =>
    apiFetchWithFallback<RestaurantMenuResponse>(
      `/api/mcp/restaurants/${encodeURIComponent(restaurantId)}/menu`,
      () => demoApi.getRestaurantMenu(restaurantId)
    ),
  joinBatch: (
    batchId: number,
    payload: {
      student_name: string;
      bhawan_room: string;
      items: { mcp_item_id: string; quantity: number }[];
    }
  ) =>
    apiFetchWithFallback<{
      batch: BatchSummary;
      order: PodOrder;
      pickup_token: PickupToken;
      traces: MCPTraceEntry[];
    }>(
      `/api/batches/${batchId}/join`,
      () => demoApi.joinBatch(batchId, payload),
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  simulateNeighborOrder: (batchId: number) =>
    apiFetchWithFallback<{
      batch: BatchSummary;
      order: PodOrder;
      pickup_token: PickupToken;
      traces: MCPTraceEntry[];
    }>(
      `/api/batches/${batchId}/simulate-neighbor`,
      () => demoApi.simulateNeighborOrder(batchId),
      { method: "POST" }
    ),
  triggerFallback: (
    batchId: number,
    payload: {
      strategy: "EXTEND_10M" | "MERGE_POD" | "CANCEL_REFUND";
      target_batch_id?: number;
      reason?: string;
    }
  ) =>
    apiFetchWithFallback<{
      batch: BatchSummary;
      affected_orders: number;
      message: string;
      traces: MCPTraceEntry[];
    }>(
      `/api/batches/${batchId}/fallback`,
      () => demoApi.triggerFallback(batchId, payload),
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  sendUpiSplit: (orderId: number) =>
    apiFetchWithFallback<PodOrder>(
      `/api/orders/${orderId}/upi-split`,
      () => demoApi.sendUpiSplit(orderId),
      { method: "POST" }
    ),
  markOrderPaid: (orderId: number) =>
    apiFetchWithFallback<PodOrder>(
      `/api/orders/${orderId}/mark-paid`,
      () => demoApi.markOrderPaid(orderId),
      { method: "POST" }
    ),
  toggleOrderRewards: (orderId: number, applied: boolean) =>
    apiFetchWithFallback<RewardsToggleResponse>(
      `/api/orders/${orderId}/rewards`,
      () => demoApi.toggleOrderRewards(orderId, applied),
      {
        method: "PATCH",
        body: JSON.stringify({ applied }),
      }
    ),
  aiDiscover: (payload: {
    prompt: string;
    pod_code?: string;
    max_budget_per_person_inr?: number;
    dietary_tags?: DietaryTag[];
  }) =>
    apiFetchWithFallback<AIDiscoverResponse>(
      "/api/ai/discover",
      () => demoApi.aiDiscover(payload),
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  getPickupTracking: (batchId: number) =>
    apiFetchWithFallback<PickupTrackingResponse>(
      `/api/pickup/${batchId}`,
      () => demoApi.getPickupTracking(batchId)
    ),
  verifyPickup: (payload: { token_code?: string; handover_pin?: string; qr_hash?: string }) =>
    apiFetchWithFallback<PickupVerifyResponse>(
      "/api/pickup/verify",
      () => demoApi.verifyPickup(payload),
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  getOpsOverview: () =>
    apiFetchWithFallback<OpsOverviewResponse>(
      "/api/ops/overview",
      () => demoApi.getOpsOverview()
    ),
  advanceBatchStatus: (batchId: number, status: BatchStatus) =>
    apiFetchWithFallback<BatchSummary>(
      `/api/ops/batches/${batchId}/status`,
      () => demoApi.advanceBatchStatus(batchId, status),
      {
        method: "POST",
        body: JSON.stringify({ status }),
      }
    ),
  demoFillBatchTo20: (batchId: number) =>
    apiFetchWithFallback<BatchSummary>(
      `/api/demo/fill-batch/${batchId}`,
      () => demoApi.demoFillBatchTo20(batchId),
      { method: "POST" }
    ),
  demoTriggerUnderfill: (batchId: number) =>
    apiFetchWithFallback<BatchSummary>(
      `/api/demo/underfill-batch/${batchId}`,
      () => demoApi.demoTriggerUnderfill(batchId),
      { method: "POST" }
    ),
  demoAdvanceRider: (batchId: number) =>
    apiFetchWithFallback<BatchSummary>(
      `/api/demo/advance-rider/${batchId}`,
      () => demoApi.demoAdvanceRider(batchId),
      { method: "POST" }
    ),
  demoResetState: () =>
    apiFetchWithFallback<{ reset: boolean }>(
      "/api/demo/reset",
      () => demoApi.demoResetState(),
      { method: "POST" }
    ),
  getMcpStatus: (force = false) => {
    if (demoMode || !SHOULD_TRY_LIVE) {
      return Promise.resolve(demoApi.getMcpStatus());
    }
    if (!force && mcpStatusPromise) {
      return mcpStatusPromise;
    }
    mcpStatusPromise = apiFetchWithFallback<MCPStatusResponse>(
      "/api/mcp/status",
      () => demoApi.getMcpStatus()
    );
    return mcpStatusPromise;
  },
  disconnectMcp: async () => {
    mcpStatusPromise = null;
    const res = await apiFetchWithFallback<MCPStatusResponse>(
      "/api/mcp/auth/disconnect",
      () => demoApi.getMcpStatus(),
      { method: "POST" }
    );
    mcpStatusPromise = Promise.resolve(res);
    return res;
  },
};
