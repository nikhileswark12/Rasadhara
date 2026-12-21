from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field

from app.models.domain import AuditLayer, BatchStatus, CrateType, DietaryTag, PaymentStatus, PickupStatus


class MCPTraceEntry(BaseModel):
    layer: Literal["SWIGGY_MCP", "RASADHARA_ENGINE"]
    provider: str
    tool: str
    status: str
    latency_ms: int
    cache: Optional[Literal["REDIS_HIT", "MEMORY_HIT", "MISS"]] = None
    request: Dict[str, Any] = Field(default_factory=dict)
    response_preview: Dict[str, Any] = Field(default_factory=dict)
    timestamp: str


class CampusPodOut(BaseModel):
    id: int
    code: str
    name: str
    short_name: str
    zone: str
    drop_landmark: str
    hostels_summary: str

    model_config = {"from_attributes": True}


class OrderItemInput(BaseModel):
    mcp_item_id: str
    item_name: Optional[str] = None
    quantity: int = Field(default=1, ge=1, le=10)
    unit_price_inr: Optional[int] = Field(default=None, ge=1)
    dietary_tag: Optional[DietaryTag] = None
    notes: Optional[str] = None


class OrderItemOut(BaseModel):
    id: int
    mcp_item_id: str
    item_name: str
    quantity: int
    unit_price_inr: int
    dietary_tag: DietaryTag
    notes: Optional[str] = None

    model_config = {"from_attributes": True}


class PickupTokenOut(BaseModel):
    id: int
    batch_id: int
    pod_order_id: int
    token_code: str
    qr_hash: str
    handover_pin: str
    crate_label: str
    crate_type: CrateType = CrateType.NON_VEG_HALAL
    slot_number: int = 1
    status: PickupStatus = PickupStatus.LOADED
    collected_at: Optional[datetime] = None
    student_name: Optional[str] = None
    bhawan_room: Optional[str] = None

    model_config = {"from_attributes": True}


class PodOrderOut(BaseModel):
    id: int
    batch_id: int
    student_name: str
    bhawan_room: str
    food_subtotal_inr: int
    delivery_share_inr: int
    student_rewards_applied: bool = False
    total_payable_inr: int = 0
    solo_fee_inr: int = 85
    savings_inr: int = 0
    payment_status: PaymentStatus
    upi_ref: Optional[str] = None
    mcp_order_ref: Optional[str] = None
    created_at: datetime
    items: List[OrderItemOut] = Field(default_factory=list)
    pickup_token: Optional[PickupTokenOut] = None

    model_config = {"from_attributes": True}


class BatchSummaryOut(BaseModel):
    id: int
    pod_id: int
    pod_code: str
    pod_name: str
    pod_short_name: str
    run_slot: str
    cutoff_at: datetime
    eta_at: datetime
    restaurant_id: str
    restaurant_name: str
    restaurant_area: str
    distance_km: float
    cuisine_tags: List[str]
    min_orders: int
    target_orders: int
    max_capacity: int
    current_orders: int
    solo_fee_inr: int
    pooled_fee_inr: int
    next_tier_orders: int
    next_tier_fee_inr: int
    savings_vs_solo_inr: int
    status: BatchStatus
    rider_stage: int = 0
    merged_into_batch_id: Optional[int] = None
    fallback_note: Optional[str] = None
    mcp_cart_ref: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class AuditLogOut(BaseModel):
    id: int
    batch_id: Optional[int] = None
    layer: AuditLayer
    action: str
    summary: str
    payload_json: Dict[str, Any]
    created_at: datetime

    model_config = {"from_attributes": True}


class BatchDetailOut(BaseModel):
    batch: BatchSummaryOut
    orders: List[PodOrderOut]
    pickup_tokens: List[PickupTokenOut]
    audit_logs: List[AuditLogOut]


class JoinBatchRequest(BaseModel):
    student_name: str = Field(..., min_length=2, max_length=120)
    bhawan_room: str = Field(..., min_length=2, max_length=120)
    items: List[OrderItemInput] = Field(..., min_length=1)


class SimulateOrderRequest(BaseModel):
    student_name: Optional[str] = None
    bhawan_room: Optional[str] = None


class JoinBatchResponse(BaseModel):
    batch: BatchSummaryOut
    order: PodOrderOut
    pickup_token: PickupTokenOut
    traces: List[MCPTraceEntry]


class FallbackRequest(BaseModel):
    strategy: Literal["EXTEND_10M", "MERGE_POD", "CANCEL_REFUND"]
    target_batch_id: Optional[int] = None
    reason: Optional[str] = None


class FallbackResponse(BaseModel):
    batch: BatchSummaryOut
    affected_orders: int
    message: str
    traces: List[MCPTraceEntry]


class AIDiscoverRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=500)
    pod_code: Optional[str] = None
    max_budget_per_person_inr: Optional[int] = Field(default=None, ge=50, le=2000)
    dietary_tags: Optional[List[DietaryTag]] = None


class AIDiscoverFilters(BaseModel):
    search_query: str = ""
    dietary_tags: List[DietaryTag] = Field(default_factory=list)
    max_budget_per_person_inr: int = Field(default=220, ge=50, le=2000)
    group_size: int = Field(default=1, ge=1, le=20)
    cuisine_keywords: List[str] = Field(default_factory=list)
    parser_mode: Literal["GEMINI_STRUCTURED", "DETERMINISTIC_FALLBACK"] = "DETERMINISTIC_FALLBACK"


class AIComboItem(BaseModel):
    mcp_item_id: str
    item_name: str
    unit_price_inr: int
    dietary_tag: DietaryTag
    category: Optional[str] = None
    description: Optional[str] = None
    image_url: Optional[str] = None
    variant_summary: Optional[str] = None
    in_stock: bool = True
    protein_g: Optional[int] = None
    calories: Optional[int] = None


class AIComboRecommendation(BaseModel):
    restaurant_id: str
    restaurant_name: str
    restaurant_area: str
    distance_km: float
    batch_id: Optional[int] = None
    run_slot: str
    is_live_mcp: bool = False
    current_orders: int
    target_orders: int
    pooled_fee_inr: int
    solo_fee_inr: int
    item: AIComboItem
    food_total_for_group_inr: int
    delivery_share_per_person_inr: int
    total_per_person_inr: int
    solo_total_per_person_inr: int
    savings_per_person_inr: int
    within_budget: bool
    over_budget_by_inr: int = 0
    batch_eligible: bool
    match_reason: str


class AIDiscoverResponse(BaseModel):
    filters: AIDiscoverFilters
    source_badge: str = "SEED_FALLBACK + PYTHON_SPLIT"
    recommendations: List[AIComboRecommendation]
    popular_alternatives: List[AIComboRecommendation] = Field(default_factory=list)
    notice: Optional[str] = None
    mcp_traces: List[MCPTraceEntry]


class PickupVerifyRequest(BaseModel):
    token_code: Optional[str] = None
    handover_pin: Optional[str] = None
    qr_hash: Optional[str] = None


class PickupVerifyResponse(BaseModel):
    verified: bool
    already_collected: bool
    message: str
    token: Optional[PickupTokenOut] = None
    batch_id: Optional[int] = None
    student_name: Optional[str] = None
    bhawan_room: Optional[str] = None
    trace: Optional[MCPTraceEntry] = None


class OpsOverviewOut(BaseModel):
    total_active_batches: int
    total_pooled_orders: int
    avg_orders_per_batch: float
    avg_delivery_cost_per_order_inr: float
    solo_delivery_benchmark_inr: int
    student_savings_total_inr: int
    rider_trips_saved: int
    batches: List[BatchSummaryOut]
    recent_audit_logs: List[AuditLogOut]
    pickup_tokens: List[PickupTokenOut]


class RewardsToggleRequest(BaseModel):
    applied: bool


class RewardsToggleResponse(BaseModel):
    order: PodOrderOut
    batch: BatchSummaryOut
    orders: List[PodOrderOut]


class CrateSlotOut(BaseModel):
    slot_number: int
    status: Literal["Loaded", "Collected", "Empty"]
    token_code: Optional[str] = None
    student_name: Optional[str] = None
    token: Optional[PickupTokenOut] = None


class CrateCompartmentOut(BaseModel):
    crate_type: CrateType
    label: str
    capacity: int
    filled: int
    collected: int
    temp_c: int
    slots: List[CrateSlotOut]


class BatchCratesResponse(BaseModel):
    batch_id: int
    crate_a: CrateCompartmentOut
    crate_b: CrateCompartmentOut
    tokens: List[PickupTokenOut]
