export type DietaryTag = "PURE_VEG" | "JAIN" | "NON_VEG" | "HALAL" | "NORTH_EAST";

export type BatchStatus =
  | "OPEN"
  | "LOCKED"
  | "EXTENDED"
  | "MERGED"
  | "PREPARING"
  | "DISPATCHED"
  | "AT_POD"
  | "COMPLETED"
  | "CANCELLED";

export type PaymentStatus = "PENDING" | "UPI_SENT" | "PAID" | "REFUNDED";

export interface MCPTraceEntry {
  layer: "SWIGGY_MCP" | "RASADHARA_ENGINE";
  provider: string;
  tool: string;
  status: string;
  latency_ms: number;
  request: Record<string, unknown>;
  response_preview: Record<string, unknown>;
  timestamp: string;
}

export interface CampusPod {
  id: number;
  code: string;
  name: string;
  short_name: string;
  zone: string;
  drop_landmark: string;
  hostels_summary: string;
}

export interface OrderItem {
  id: number;
  mcp_item_id: string;
  item_name: string;
  quantity: number;
  unit_price_inr: number;
  dietary_tag: DietaryTag;
  notes?: string | null;
}

export interface PickupToken {
  id: number;
  batch_id: number;
  pod_order_id: number;
  token_code: string;
  qr_hash: string;
  handover_pin: string;
  crate_label: string;
  collected_at?: string | null;
  student_name?: string | null;
  bhawan_room?: string | null;
}

export interface PodOrder {
  id: number;
  batch_id: number;
  student_name: string;
  bhawan_room: string;
  food_subtotal_inr: number;
  delivery_share_inr: number;
  total_payable_inr: number;
  solo_fee_inr: number;
  savings_inr: number;
  payment_status: PaymentStatus;
  upi_ref?: string | null;
  mcp_order_ref?: string | null;
  created_at: string;
  items: OrderItem[];
  pickup_token?: PickupToken | null;
}

export interface BatchSummary {
  id: number;
  pod_id: number;
  pod_code: string;
  pod_name: string;
  pod_short_name: string;
  run_slot: string;
  cutoff_at: string;
  eta_at: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_area: string;
  distance_km: number;
  cuisine_tags: string[];
  min_orders: number;
  target_orders: number;
  max_capacity: number;
  current_orders: number;
  solo_fee_inr: number;
  pooled_fee_inr: number;
  next_tier_orders: number;
  next_tier_fee_inr: number;
  savings_vs_solo_inr: number;
  status: BatchStatus;
  merged_into_batch_id?: number | null;
  fallback_note?: string | null;
  mcp_cart_ref?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLog {
  id: number;
  batch_id?: number | null;
  layer: "SWIGGY_MCP" | "RASADHARA_ENGINE";
  action: string;
  summary: string;
  payload_json: Record<string, unknown>;
  created_at: string;
}

export interface BatchDetail {
  batch: BatchSummary;
  orders: PodOrder[];
  pickup_tokens: PickupToken[];
  audit_logs: AuditLog[];
}

export interface RestaurantMenuItem {
  mcp_item_id: string;
  item_name: string;
  unit_price_inr: number;
  dietary_tag: DietaryTag;
  protein_g?: number;
  calories?: number;
  keywords: string[];
}

export interface RestaurantMenuResponse {
  restaurant: {
    restaurant_id: string;
    restaurant_name: string;
    restaurant_area: string;
    distance_km: number;
    rating: number;
    prep_mins: number;
    cuisine_tags: string[];
    dietary_tags: string[];
    menu: RestaurantMenuItem[];
  };
  mcp_trace: MCPTraceEntry;
}

export interface AIDiscoverFilters {
  dietary_tags: DietaryTag[];
  max_budget_per_person_inr: number;
  group_size: number;
  cuisine_keywords: string[];
  parser_mode: "GEMINI_STRUCTURED" | "DETERMINISTIC_FALLBACK";
}

export interface AIComboRecommendation {
  restaurant_id: string;
  restaurant_name: string;
  restaurant_area: string;
  distance_km: number;
  batch_id?: number | null;
  run_slot: string;
  current_orders: number;
  target_orders: number;
  pooled_fee_inr: number;
  solo_fee_inr: number;
  item: {
    mcp_item_id: string;
    item_name: string;
    unit_price_inr: number;
    dietary_tag: DietaryTag;
    protein_g?: number | null;
    calories?: number | null;
  };
  food_total_for_group_inr: number;
  delivery_share_per_person_inr: number;
  total_per_person_inr: number;
  solo_total_per_person_inr: number;
  savings_per_person_inr: number;
  within_budget: boolean;
  batch_eligible: boolean;
  match_reason: string;
}

export interface AIDiscoverResponse {
  filters: AIDiscoverFilters;
  recommendations: AIComboRecommendation[];
  mcp_traces: MCPTraceEntry[];
}

export interface PickupTrackingResponse {
  batch: BatchSummary;
  pod: {
    code: string;
    name: string;
    drop_landmark: string;
  };
  stages: {
    key: string;
    title: string;
    subtitle: string;
    completed: boolean;
    active: boolean;
  }[];
  tokens: PickupToken[];
  mcp_tracking: Record<string, unknown>;
  mcp_trace: MCPTraceEntry;
}

export interface PickupVerifyResponse {
  verified: boolean;
  already_collected: boolean;
  message: string;
  token?: PickupToken | null;
  batch_id?: number | null;
  student_name?: string | null;
  bhawan_room?: string | null;
  trace?: MCPTraceEntry | null;
}

export interface OpsOverviewResponse {
  total_active_batches: number;
  total_pooled_orders: number;
  avg_orders_per_batch: number;
  avg_delivery_cost_per_order_inr: number;
  solo_delivery_benchmark_inr: number;
  student_savings_total_inr: number;
  rider_trips_saved: number;
  batches: BatchSummary[];
  recent_audit_logs: AuditLog[];
  pickup_tokens: PickupToken[];
}
