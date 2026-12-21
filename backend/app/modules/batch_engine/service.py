import hashlib
import random
from datetime import timedelta
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.cache import cache_service
from app.core.ws_manager import ws_manager
from app.models.domain import (
    AuditLayer,
    BatchAuditLog,
    BatchStatus,
    CampusPod,
    CityRunBatch,
    CrateType,
    DietaryTag,
    OrderItem,
    PaymentStatus,
    PickupStatus,
    PickupToken,
    PodOrder,
    utcnow,
)
from app.modules.mcp_client.provider import CommerceProvider
from app.schemas.common import (
    AuditLogOut,
    BatchCratesResponse,
    BatchDetailOut,
    BatchSummaryOut,
    CampusPodOut,
    CrateCompartmentOut,
    CrateSlotOut,
    FallbackRequest,
    FallbackResponse,
    JoinBatchRequest,
    JoinBatchResponse,
    MCPTraceEntry,
    OrderItemOut,
    PickupTokenOut,
    PodOrderOut,
    SimulateOrderRequest,
)


SIMULATED_STUDENTS = [
    ("Karan", "Tagore C-109"),
    ("Priya", "Shastri B-214"),
    ("Harsh", "Tagore A-302"),
    ("Nisha", "Teresa A-205"),
    ("Manav", "Tagore B-118"),
    ("Ritu", "Sarojini C-310"),
    ("Aditya", "Ratan Tata B-112"),
    ("Simran", "Shastri C-401"),
    ("Yash", "Tagore B-209"),
    ("Komal", "Limda PG #09"),
]


def _compute_pooled_fee(order_count: int) -> int:
    return 15 if order_count >= 20 else 20


def _crate_for_items(tags: List[DietaryTag]) -> str:
    if any(t == DietaryTag.NORTH_EAST for t in tags):
        return "Crate B • Non-Veg & North-East Segregated"
    if any(t in (DietaryTag.NON_VEG, DietaryTag.HALAL) for t in tags):
        if any(t == DietaryTag.HALAL for t in tags):
            return "Crate B • Non-Veg (Halal) Segregated"
        return "Crate B • Non-Veg Segregated"
    if any(t == DietaryTag.JAIN for t in tags):
        return "Crate A • Pure Veg & Jain Segregated"
    return "Crate A • Pure Veg Segregated"


def _crate_type_for_items(tags: List[DietaryTag]) -> CrateType:
    if tags and all(t in (DietaryTag.PURE_VEG, DietaryTag.JAIN) for t in tags):
        return CrateType.PURE_VEG_JAIN
    return CrateType.NON_VEG_HALAL


def serialize_pickup_token(
    token: PickupToken,
    student_name: Optional[str] = None,
    bhawan_room: Optional[str] = None,
) -> PickupTokenOut:
    return PickupTokenOut(
        id=token.id,
        batch_id=token.batch_id,
        pod_order_id=token.pod_order_id,
        token_code=token.token_code,
        qr_hash=token.qr_hash,
        handover_pin=token.handover_pin,
        crate_label=token.crate_label,
        crate_type=token.crate_type,
        slot_number=token.slot_number,
        status=token.status,
        collected_at=token.collected_at,
        student_name=student_name,
        bhawan_room=bhawan_room,
    )


def serialize_batch(batch: CityRunBatch, pod: CampusPod) -> BatchSummaryOut:
    next_tier_orders = batch.max_capacity if batch.current_orders >= batch.target_orders else batch.target_orders
    next_tier_fee = 15
    savings = max(0, batch.solo_fee_inr - batch.pooled_fee_inr)
    return BatchSummaryOut(
        id=batch.id,
        pod_id=batch.pod_id,
        pod_code=pod.code,
        pod_name=pod.name,
        pod_short_name=pod.short_name,
        run_slot=batch.run_slot,
        cutoff_at=batch.cutoff_at,
        eta_at=batch.eta_at,
        restaurant_id=batch.restaurant_id,
        restaurant_name=batch.restaurant_name,
        restaurant_area=batch.restaurant_area,
        distance_km=batch.distance_km,
        cuisine_tags=list(batch.cuisine_tags or []),
        min_orders=batch.min_orders,
        target_orders=batch.target_orders,
        max_capacity=batch.max_capacity,
        current_orders=batch.current_orders,
        solo_fee_inr=batch.solo_fee_inr,
        pooled_fee_inr=batch.pooled_fee_inr,
        next_tier_orders=next_tier_orders,
        next_tier_fee_inr=next_tier_fee,
        savings_vs_solo_inr=savings,
        status=batch.status,
        rider_stage=batch.rider_stage,
        merged_into_batch_id=batch.merged_into_batch_id,
        fallback_note=batch.fallback_note,
        mcp_cart_ref=batch.mcp_cart_ref,
        created_at=batch.created_at,
        updated_at=batch.updated_at,
    )


def serialize_order(order: PodOrder, solo_fee_inr: int = 85) -> PodOrderOut:
    items_out = [OrderItemOut.model_validate(i) for i in order.items]
    token_out = None
    if order.pickup_token is not None:
        token_out = serialize_pickup_token(
            order.pickup_token,
            student_name=order.student_name,
            bhawan_room=order.bhawan_room,
        )
    return PodOrderOut(
        id=order.id,
        batch_id=order.batch_id,
        student_name=order.student_name,
        bhawan_room=order.bhawan_room,
        food_subtotal_inr=order.food_subtotal_inr,
        delivery_share_inr=order.delivery_share_inr,
        student_rewards_applied=order.student_rewards_applied,
        total_payable_inr=order.food_subtotal_inr + order.delivery_share_inr,
        solo_fee_inr=solo_fee_inr,
        savings_inr=max(0, solo_fee_inr - order.delivery_share_inr),
        payment_status=order.payment_status,
        upi_ref=order.upi_ref,
        mcp_order_ref=order.mcp_order_ref,
        created_at=order.created_at,
        items=items_out,
        pickup_token=token_out,
    )


PODS_CACHE_KEY = "rasadhara:v1:pods"
PODS_TTL_SECONDS = 600
BATCHES_CACHE_PREFIX = "rasadhara:v1:batches:"
BATCHES_TTL_SECONDS = 30


async def invalidate_batch_caches() -> None:
    await cache_service.delete_prefix(BATCHES_CACHE_PREFIX)


async def list_pods(db: AsyncSession) -> List[CampusPodOut]:
    cached = await cache_service.get_json(PODS_CACHE_KEY)
    if isinstance(cached, list):
        return [CampusPodOut.model_validate(item) for item in cached]

    res = await db.execute(select(CampusPod).order_by(CampusPod.id.asc()))
    pods = [CampusPodOut.model_validate(p) for p in res.scalars().all()]
    await cache_service.set_json(
        PODS_CACHE_KEY,
        [p.model_dump(mode="json") for p in pods],
        PODS_TTL_SECONDS,
    )
    return pods


async def list_batches(db: AsyncSession, pod_code: Optional[str] = None) -> List[BatchSummaryOut]:
    cache_key = f"{BATCHES_CACHE_PREFIX}{pod_code or 'all'}"
    cached = await cache_service.get_json(cache_key)
    if isinstance(cached, list):
        return [BatchSummaryOut.model_validate(item) for item in cached]

    stmt = (
        select(CityRunBatch, CampusPod)
        .join(CampusPod, CityRunBatch.pod_id == CampusPod.id)
        .order_by(CityRunBatch.id.asc())
    )
    if pod_code:
        stmt = stmt.where(CampusPod.code == pod_code)
    rows = (await db.execute(stmt)).all()
    summaries = [serialize_batch(batch, pod) for batch, pod in rows]
    await cache_service.set_json(
        cache_key,
        [b.model_dump(mode="json") for b in summaries],
        BATCHES_TTL_SECONDS,
    )
    return summaries


async def get_batch_detail(db: AsyncSession, batch_id: int) -> BatchDetailOut:
    batch = (
        await db.execute(
            select(CityRunBatch)
            .where(CityRunBatch.id == batch_id)
            .options(selectinload(CityRunBatch.pod))
        )
    ).scalar_one_or_none()
    if batch is None:
        raise HTTPException(status_code=404, detail=f"Batch {batch_id} not found")

    orders = list(
        (
            await db.execute(
                select(PodOrder)
                .where(PodOrder.batch_id == batch_id)
                .options(selectinload(PodOrder.items), selectinload(PodOrder.pickup_token))
                .order_by(PodOrder.id.asc())
            )
        )
        .scalars()
        .all()
    )
    audit_logs = list(
        (
            await db.execute(
                select(BatchAuditLog)
                .where(BatchAuditLog.batch_id == batch_id)
                .order_by(BatchAuditLog.id.desc())
                .limit(40)
            )
        )
        .scalars()
        .all()
    )

    orders_out = [serialize_order(o, batch.solo_fee_inr) for o in orders]
    tokens_out = [o.pickup_token for o in orders_out if o.pickup_token is not None]
    logs_out = [AuditLogOut.model_validate(l) for l in audit_logs]

    return BatchDetailOut(
        batch=serialize_batch(batch, batch.pod),
        orders=orders_out,
        pickup_tokens=tokens_out,
        audit_logs=logs_out,
    )


async def _broadcast_batch_state(
    batch: CityRunBatch,
    pod: CampusPod,
    event_type: str,
    message: str,
) -> None:
    summary = serialize_batch(batch, pod)
    await ws_manager.broadcast_batch_update(
        batch.id,
        {
            "event": event_type,
            "message": message,
            "batch": summary.model_dump(mode="json"),
        },
    )


async def join_batch_locked(
    db: AsyncSession,
    batch_id: int,
    payload: JoinBatchRequest,
    provider: CommerceProvider,
) -> JoinBatchResponse:
    """Join a batch using PostgreSQL FOR UPDATE row locking to prevent race overfills."""
    traces: List[MCPTraceEntry] = []

    # 1. Row-lock the target batch before reading/incrementing current_orders
    batch_stmt = (
        select(CityRunBatch)
        .where(CityRunBatch.id == batch_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    batch = (await db.execute(batch_stmt)).scalar_one_or_none()
    if batch is None:
        raise HTTPException(status_code=404, detail=f"Batch {batch_id} not found")

    pod = (await db.execute(select(CampusPod).where(CampusPod.id == batch.pod_id))).scalar_one()

    if batch.status not in (BatchStatus.OPEN, BatchStatus.EXTENDED):
        raise HTTPException(
            status_code=409,
            detail=f"Batch {batch.id} is {batch.status.value} and cannot accept new orders.",
        )

    if batch.current_orders >= batch.max_capacity:
        raise HTTPException(
            status_code=409,
            detail=f"Batch {batch.id} is full ({batch.current_orders}/{batch.max_capacity}).",
        )

    # 2. Fetch authoritative menu via Swiggy MCP layer (SWIGGY_MCP boundary)
    menu_data, menu_trace = await provider.get_menu(batch.restaurant_id)
    traces.append(menu_trace)
    menu_lookup: Dict[str, Dict[str, Any]] = {}
    if menu_data:
        menu_lookup = {m["mcp_item_id"]: m for m in menu_data.get("menu", [])}

    resolved_items: List[Dict[str, Any]] = []
    food_subtotal = 0
    item_tags: List[DietaryTag] = []

    for req_item in payload.items:
        cat_item = menu_lookup.get(req_item.mcp_item_id)
        if cat_item is None and (req_item.item_name is None or req_item.unit_price_inr is None):
            raise HTTPException(
                status_code=400,
                detail=f"Unknown menu item {req_item.mcp_item_id} for {batch.restaurant_name}",
            )
        name = req_item.item_name or cat_item["item_name"]
        unit_price = req_item.unit_price_inr or int(cat_item["unit_price_inr"])
        raw_tag = req_item.dietary_tag or DietaryTag(cat_item["dietary_tag"])
        item_tags.append(raw_tag)
        food_subtotal += unit_price * req_item.quantity
        resolved_items.append(
            {
                "mcp_item_id": req_item.mcp_item_id,
                "item_name": name,
                "quantity": req_item.quantity,
                "unit_price_inr": unit_price,
                "dietary_tag": raw_tag,
                "notes": req_item.notes,
            }
        )

    # 3. Call Swiggy MCP base cart creation (SWIGGY_MCP boundary)
    cart_res, cart_trace = await provider.create_base_cart(
        restaurant_id=batch.restaurant_id,
        items=[
            {
                "mcp_item_id": i["mcp_item_id"],
                "quantity": i["quantity"],
                "unit_price_inr": i["unit_price_inr"],
            }
            for i in resolved_items
        ],
        pod_code=pod.code,
    )
    traces.append(cart_trace)

    # 4. Deterministic Rasadhara orchestration: increment orders & recalculate fee tier
    prev_fee = batch.pooled_fee_inr
    batch.current_orders += 1
    new_fee = _compute_pooled_fee(batch.current_orders)
    batch.pooled_fee_inr = new_fee

    if batch.current_orders >= batch.max_capacity:
        batch.status = BatchStatus.LOCKED

    # If tier dropped from Rs 20 to Rs 15 at 20 orders, pass savings to existing non-rewards batch orders too
    if new_fee < prev_fee:
        existing_orders = (
            await db.execute(select(PodOrder).where(PodOrder.batch_id == batch.id))
        ).scalars().all()
        for ex in existing_orders:
            if not ex.student_rewards_applied:
                ex.delivery_share_inr = new_fee

    new_order = PodOrder(
        batch_id=batch.id,
        student_name=payload.student_name.strip(),
        bhawan_room=payload.bhawan_room.strip(),
        food_subtotal_inr=food_subtotal,
        delivery_share_inr=new_fee,
        payment_status=PaymentStatus.PENDING,
        mcp_order_ref=cart_res.get("mcp_order_ref"),
    )
    db.add(new_order)
    await db.flush()

    for it in resolved_items:
        db.add(
            OrderItem(
                pod_order_id=new_order.id,
                mcp_item_id=it["mcp_item_id"],
                item_name=it["item_name"],
                quantity=it["quantity"],
                unit_price_inr=it["unit_price_inr"],
                dietary_tag=it["dietary_tag"],
                notes=it["notes"],
            )
        )

    # Generate unique PickupToken (avoiding any collision with seeded codes like #PU-TAG-08..21)
    pod_prefix = pod.code[:3].upper()
    candidate_num = new_order.id
    token_code = f"#PU-{pod_prefix}-{candidate_num:02d}"
    existing_tok = (
        await db.execute(select(PickupToken.id).where(PickupToken.token_code == token_code))
    ).scalar_one_or_none()
    if existing_tok is not None:
        token_code = f"#PU-{pod_prefix}-{candidate_num + 50:02d}"
    pin = f"{random.Random(new_order.id * 7919).randint(1000, 9999)}"
    qr_hash = hashlib.sha256(f"rasadhara:{batch.id}:{token_code}".encode()).hexdigest()[:24]
    crate_label = _crate_for_items(item_tags)
    crate_type = _crate_type_for_items(item_tags)

    existing_slots = set(
        (
            await db.execute(
                select(PickupToken.slot_number).where(
                    PickupToken.batch_id == batch.id,
                    PickupToken.crate_type == crate_type,
                )
            )
        )
        .scalars()
        .all()
    )
    slot_num = 1
    while slot_num in existing_slots:
        slot_num += 1

    token = PickupToken(
        batch_id=batch.id,
        pod_order_id=new_order.id,
        token_code=token_code,
        qr_hash=qr_hash,
        handover_pin=pin,
        crate_label=crate_label,
        crate_type=crate_type,
        slot_number=slot_num,
        status=PickupStatus.LOADED,
    )
    db.add(token)

    # Record strict boundary audit logs
    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.SWIGGY_MCP,
            action=cart_trace.tool,
            summary=f"Created base Swiggy cart {cart_res.get('mcp_order_ref')} for {payload.student_name}.",
            payload_json=cart_trace.model_dump(mode="json"),
        )
    )
    engine_summary = (
        f"Row-locked join: {payload.student_name} ({payload.bhawan_room}) joined batch #{batch.id} "
        f"({batch.current_orders}/{batch.target_orders}, ₹{new_fee} pooled fee)."
    )
    if new_fee < prev_fee:
        engine_summary += f" Tier unlocked: ₹{prev_fee} → ₹{new_fee}!"

    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.RASADHARA_ENGINE,
            action="rasadhara.row_locked_join",
            summary=engine_summary,
            payload_json={
                "order_id": new_order.id,
                "current_orders": batch.current_orders,
                "pooled_fee_inr": new_fee,
                "tier_dropped": new_fee < prev_fee,
                "token_code": token_code,
            },
        )
    )

    await db.commit()
    await invalidate_batch_caches()

    # Reload order with relationships
    loaded_order = (
        await db.execute(
            select(PodOrder)
            .where(PodOrder.id == new_order.id)
            .options(selectinload(PodOrder.items), selectinload(PodOrder.pickup_token))
        )
    ).scalar_one()
    await db.refresh(batch)

    engine_trace = MCPTraceEntry(
        layer="RASADHARA_ENGINE",
        provider="RasadharaBatchEngine",
        tool="rasadhara.join_batch_locked",
        status="OK",
        latency_ms=14,
        request={"batch_id": batch.id, "student_name": payload.student_name},
        response_preview={
            "current_orders": batch.current_orders,
            "pooled_fee_inr": batch.pooled_fee_inr,
            "token_code": token_code,
        },
        timestamp=utcnow().isoformat(),
    )
    traces.append(engine_trace)

    await _broadcast_batch_state(
        batch,
        pod,
        event_type="BATCH_ORDER_JOINED",
        message=engine_summary,
    )

    order_out = serialize_order(loaded_order, batch.solo_fee_inr)
    assert order_out.pickup_token is not None
    return JoinBatchResponse(
        batch=serialize_batch(batch, pod),
        order=order_out,
        pickup_token=order_out.pickup_token,
        traces=traces,
    )


async def simulate_neighbor_order(
    db: AsyncSession,
    batch_id: int,
    payload: Optional[SimulateOrderRequest],
    provider: CommerceProvider,
) -> JoinBatchResponse:
    """Simulate a Parul University neighbor joining the batch."""
    row = (
        await db.execute(
            select(CityRunBatch.restaurant_id, CityRunBatch.current_orders).where(CityRunBatch.id == batch_id)
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Batch {batch_id} not found")

    restaurant_id, approx_orders = row
    menu_data, _ = await provider.get_menu(restaurant_id)
    if not menu_data or not menu_data.get("menu"):
        raise HTTPException(status_code=500, detail="Restaurant menu unavailable")

    student_name, bhawan_room = SIMULATED_STUDENTS[approx_orders % len(SIMULATED_STUDENTS)]
    if payload and payload.student_name:
        student_name = payload.student_name
    if payload and payload.bhawan_room:
        bhawan_room = payload.bhawan_room

    menu_item = menu_data["menu"][approx_orders % len(menu_data["menu"])]
    join_req = JoinBatchRequest(
        student_name=student_name,
        bhawan_room=bhawan_room,
        items=[
            {
                "mcp_item_id": menu_item["mcp_item_id"],
                "quantity": 1,
            }
        ],
    )
    return await join_batch_locked(db, batch_id, join_req, provider)


async def apply_batch_fallback(
    db: AsyncSession,
    batch_id: int,
    payload: FallbackRequest,
) -> FallbackResponse:
    """Handle under-filled batch fallbacks: EXTEND_10M, MERGE_POD, CANCEL_REFUND."""
    batch = (
        await db.execute(
            select(CityRunBatch)
            .where(CityRunBatch.id == batch_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if batch is None:
        raise HTTPException(status_code=404, detail=f"Batch {batch_id} not found")

    pod = (await db.execute(select(CampusPod).where(CampusPod.id == batch.pod_id))).scalar_one()

    orders = list(
        (await db.execute(select(PodOrder).where(PodOrder.batch_id == batch.id))).scalars().all()
    )
    affected = len(orders)

    if payload.strategy == "EXTEND_10M":
        batch.cutoff_at = batch.cutoff_at + timedelta(minutes=10)
        batch.eta_at = batch.eta_at + timedelta(minutes=10)
        batch.status = BatchStatus.EXTENDED
        batch.fallback_note = (
            payload.reason
            or f"Extended cut-off by +10 mins to attract {max(1, batch.min_orders - batch.current_orders)} more campus orders."
        )
        msg = f"Cut-off extended +10 mins for {batch.restaurant_name} ({batch.current_orders}/{batch.min_orders} min)."

    elif payload.strategy == "MERGE_POD":
        target: Optional[CityRunBatch] = None
        if payload.target_batch_id:
            target = (
                await db.execute(
                    select(CityRunBatch)
                    .where(CityRunBatch.id == payload.target_batch_id)
                    .with_for_update()
                )
            ).scalar_one_or_none()
        else:
            # Find another open/extended batch with room
            candidates = (
                await db.execute(
                    select(CityRunBatch)
                    .where(
                        CityRunBatch.id != batch.id,
                        CityRunBatch.status.in_([BatchStatus.OPEN, BatchStatus.EXTENDED]),
                    )
                    .order_by(CityRunBatch.current_orders.desc())
                )
            ).scalars().all()
            for c in candidates:
                if c.current_orders + batch.current_orders <= c.max_capacity:
                    target = (
                        await db.execute(
                            select(CityRunBatch).where(CityRunBatch.id == c.id).with_for_update()
                        )
                    ).scalar_one_or_none()
                    break

        if target is None:
            raise HTTPException(
                status_code=409,
                detail="No compatible open batch found with enough capacity to merge.",
            )

        target_pod = (await db.execute(select(CampusPod).where(CampusPod.id == target.pod_id))).scalar_one()
        moved_count = batch.current_orders
        target.current_orders = min(target.max_capacity, target.current_orders + moved_count)
        target.pooled_fee_inr = _compute_pooled_fee(target.current_orders)
        if target.current_orders >= target.max_capacity:
            target.status = BatchStatus.LOCKED

        for o in orders:
            o.batch_id = target.id
            o.delivery_share_inr = 0 if o.student_rewards_applied else target.pooled_fee_inr
        tokens = (
            await db.execute(select(PickupToken).where(PickupToken.batch_id == batch.id))
        ).scalars().all()
        for t in tokens:
            t.batch_id = target.id

        batch.status = BatchStatus.MERGED
        batch.merged_into_batch_id = target.id
        batch.current_orders = 0
        batch.fallback_note = (
            payload.reason
            or f"Merged {moved_count} orders into Batch #{target.id} ({target_pod.short_name} • {target.restaurant_name}) at ₹{target.pooled_fee_inr} fee."
        )
        msg = batch.fallback_note

        db.add(
            BatchAuditLog(
                batch_id=target.id,
                layer=AuditLayer.RASADHARA_ENGINE,
                action="rasadhara.pod_merge_received",
                summary=f"Absorbed {moved_count} orders from Batch #{batch.id}; now {target.current_orders}/{target.target_orders} (₹{target.pooled_fee_inr}).",
                payload_json={"source_batch_id": batch.id, "moved_orders": moved_count},
            )
        )

    else:  # CANCEL_REFUND
        batch.status = BatchStatus.CANCELLED
        for o in orders:
            o.payment_status = PaymentStatus.REFUNDED
        batch.fallback_note = (
            payload.reason
            or f"Batch cancelled below minimum ({batch.current_orders}/{batch.min_orders}); instant UPI refunds triggered for {affected} student orders."
        )
        msg = batch.fallback_note

    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.RASADHARA_ENGINE,
            action=f"rasadhara.fallback_{payload.strategy.lower()}",
            summary=msg,
            payload_json={
                "strategy": payload.strategy,
                "affected_orders": affected,
                "merged_into_batch_id": batch.merged_into_batch_id,
            },
        )
    )

    await db.commit()
    await db.refresh(batch)
    await invalidate_batch_caches()

    trace = MCPTraceEntry(
        layer="RASADHARA_ENGINE",
        provider="RasadharaFallbackEngine",
        tool=f"rasadhara.fallback.{payload.strategy.lower()}",
        status="OK",
        latency_ms=11,
        request={"batch_id": batch.id, "strategy": payload.strategy},
        response_preview={"status": batch.status.value, "affected_orders": affected, "note": batch.fallback_note},
        timestamp=utcnow().isoformat(),
    )

    await _broadcast_batch_state(
        batch,
        pod,
        event_type=f"BATCH_FALLBACK_{payload.strategy}",
        message=msg,
    )

    return FallbackResponse(
        batch=serialize_batch(batch, pod),
        affected_orders=affected,
        message=msg,
        traces=[trace],
    )


def _build_compartment(
    crate_type: CrateType,
    label: str,
    base_capacity: int,
    temp_c: int,
    rows: List[Tuple[PickupToken, PodOrder]],
) -> CrateCompartmentOut:
    max_slot = max([t.slot_number for t, _ in rows], default=0)
    capacity = max(base_capacity, max_slot, len(rows))
    slots: List[CrateSlotOut] = [
        CrateSlotOut(slot_number=idx, status="Empty")
        for idx in range(1, capacity + 1)
    ]

    for token, order in rows:
        target_idx = max(0, min(capacity - 1, token.slot_number - 1))
        if slots[target_idx].status != "Empty":
            free_idx = next((i for i, s in enumerate(slots) if s.status == "Empty"), target_idx)
            target_idx = free_idx
        tok_out = serialize_pickup_token(token, order.student_name, order.bhawan_room)
        is_collected = token.status == PickupStatus.COLLECTED or token.collected_at is not None
        slots[target_idx] = CrateSlotOut(
            slot_number=target_idx + 1,
            status="Collected" if is_collected else "Loaded",
            token_code=token.token_code,
            student_name=order.student_name,
            token=tok_out,
        )

    filled = sum(1 for s in slots if s.status != "Empty")
    collected = sum(1 for s in slots if s.status == "Collected")
    return CrateCompartmentOut(
        crate_type=crate_type,
        label=label,
        capacity=capacity,
        filled=filled,
        collected=collected,
        temp_c=temp_c,
        slots=slots,
    )


async def get_batch_crates(db: AsyncSession, batch_id: int) -> BatchCratesResponse:
    batch = (
        await db.execute(select(CityRunBatch).where(CityRunBatch.id == batch_id))
    ).scalar_one_or_none()
    if batch is None:
        raise HTTPException(status_code=404, detail=f"Batch {batch_id} not found")

    rows = (
        await db.execute(
            select(PickupToken, PodOrder)
            .join(PodOrder, PickupToken.pod_order_id == PodOrder.id)
            .where(PickupToken.batch_id == batch_id)
            .order_by(PickupToken.slot_number.asc(), PickupToken.id.asc())
        )
    ).all()

    crate_a_rows = [(t, o) for t, o in rows if t.crate_type == CrateType.PURE_VEG_JAIN]
    crate_b_rows = [(t, o) for t, o in rows if t.crate_type == CrateType.NON_VEG_HALAL]

    tokens_out = [serialize_pickup_token(t, o.student_name, o.bhawan_room) for t, o in rows]
    return BatchCratesResponse(
        batch_id=batch_id,
        crate_a=_build_compartment(
            CrateType.PURE_VEG_JAIN,
            "Crate A — Pure Veg & Jain Only",
            14,
            66,
            crate_a_rows,
        ),
        crate_b=_build_compartment(
            CrateType.NON_VEG_HALAL,
            "Crate B — Non-Veg & Halal Segregated",
            10,
            64,
            crate_b_rows,
        ),
        tokens=tokens_out,
    )
