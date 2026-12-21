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

export type CrateType = "PURE_VEG_JAIN" | "NON_VEG_HALAL";

export type PickupStatus = "LOADED" | "COLLECTED";

export interface MCPTraceEntry {
  layer: "SWIGGY_MCP" | "RASADHARA_ENGINE";
  provider: string;
  tool: string;
  status: string;
  latency_ms: number;
  cache?: "REDIS_HIT" | "MEMORY_HIT" | "MISS" | null;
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
  crate_type?: CrateType;
  slot_number?: number;
  status?: PickupStatus;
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
  student_rewards_applied?: boolean;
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
  rider_stage?: number;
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
  category?: string | null;
  description?: string | null;
  image_url?: string | null;
  variant_summary?: string | null;
  in_stock?: boolean;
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
    is_live_mcp?: boolean;
    categories?: { title: string; items: RestaurantMenuItem[] }[];
    menu: RestaurantMenuItem[];
  };
  mcp_trace: MCPTraceEntry;
}

export interface AIDiscoverFilters {
  search_query?: string;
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
  is_live_mcp?: boolean;
  current_orders: number;
  target_orders: number;
  pooled_fee_inr: number;
  solo_fee_inr: number;
  item: {
    mcp_item_id: string;
    item_name: string;
    unit_price_inr: number;
    dietary_tag: DietaryTag;
    category?: string | null;
    description?: string | null;
    image_url?: string | null;
    variant_summary?: string | null;
    in_stock?: boolean;
    protein_g?: number | null;
    calories?: number | null;
  };
  food_total_for_group_inr: number;
  delivery_share_per_person_inr: number;
  total_per_person_inr: number;
  solo_total_per_person_inr: number;
  savings_per_person_inr: number;
  within_budget: boolean;
  over_budget_by_inr?: number;
  batch_eligible: boolean;
  match_reason: string;
}

export interface AIDiscoverResponse {
  filters: AIDiscoverFilters;
  source_badge?: string;
  recommendations: AIComboRecommendation[];
  popular_alternatives?: AIComboRecommendation[];
  notice?: string | null;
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

export interface LocalCartItem {
  mcp_item_id: string;
  item_name: string;
  unit_price_inr: number;
  dietary_tag: DietaryTag;
  batch_id: number;
  restaurant_id: string;
  restaurant_name: string;
  pooled_fee_inr: number;
  solo_fee_inr: number;
  quantity: number;
}

export interface RewardsToggleResponse {
  order: PodOrder;
  batch: BatchSummary;
  orders: PodOrder[];
}

export interface CrateSlot {
  slot_number: number;
  status: "Loaded" | "Collected" | "Empty";
  token_code?: string | null;
  student_name?: string | null;
  token?: PickupToken | null;
}

export interface CrateCompartment {
  crate_type: CrateType;
  label: string;
  capacity: number;
  filled: number;
  collected: number;
  temp_c: number;
  slots: CrateSlot[];
}

export interface BatchCratesResponse {
  batch_id: number;
  crate_a: CrateCompartment;
  crate_b: CrateCompartment;
  tokens: PickupToken[];
}

export interface MCPStatusResponse {
  mode: "LIVE_MCP" | "SEED_FALLBACK";
  connected: boolean;
  tools_discovered: number;
  active_address: string | null;
  cache_backend?: "redis" | "memory_fallback";
  cooldown_seconds_remaining?: number;
  reauth_required?: boolean;
  live_mcp_enabled?: boolean;
  last_error?: string | null;
}
