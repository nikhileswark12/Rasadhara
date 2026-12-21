from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache_service
from app.core.database import get_db
from app.core.ws_manager import ws_manager
from app.models.domain import (
    AuditLayer,
    BatchAuditLog,
    BatchStatus,
    CampusPod,
    CityRunBatch,
    PickupToken,
    PodOrder,
)
from app.modules.batch_engine.service import (
    PODS_CACHE_KEY,
    invalidate_batch_caches,
    list_batches,
    serialize_batch,
    serialize_pickup_token,
)
from app.schemas.common import AuditLogOut, BatchSummaryOut, OpsOverviewOut
from app.seed import seed_database

router = APIRouter(tags=["ops"])


class AdvanceStatusRequest(BaseModel):
    status: BatchStatus


@router.get("/api/ops/overview", response_model=OpsOverviewOut)
async def get_ops_overview(db: AsyncSession = Depends(get_db)) -> OpsOverviewOut:
    batches = await list_batches(db)
    active_batches = [
        b
        for b in batches
        if b.status not in (BatchStatus.CANCELLED, BatchStatus.MERGED)
    ]
    total_pooled_orders = sum(b.current_orders for b in active_batches)
    avg_orders = round(total_pooled_orders / len(active_batches), 1) if active_batches else 0.0

    # Weighted avg delivery fee per order across active batches
    total_fee_collected = sum(b.current_orders * b.pooled_fee_inr for b in active_batches)
    avg_fee = round(total_fee_collected / total_pooled_orders, 1) if total_pooled_orders else 20.0
    solo_benchmark = 85
    student_savings = sum(
        b.current_orders * max(0, b.solo_fee_inr - b.pooled_fee_inr)
        for b in active_batches
    )
    rider_trips_saved = max(0, total_pooled_orders - len(active_batches))

    logs = list(
        (
            await db.execute(
                select(BatchAuditLog).order_by(BatchAuditLog.id.desc()).limit(30)
            )
        )
        .scalars()
        .all()
    )

    tokens_rows = (
        await db.execute(
            select(PickupToken, PodOrder)
            .join(PodOrder, PickupToken.pod_order_id == PodOrder.id)
            .order_by(PickupToken.id.asc())
            .limit(40)
        )
    ).all()

    pickup_tokens = [
        serialize_pickup_token(t, student_name=o.student_name, bhawan_room=o.bhawan_room)
        for t, o in tokens_rows
    ]

    return OpsOverviewOut(
        total_active_batches=len(active_batches),
        total_pooled_orders=total_pooled_orders,
        avg_orders_per_batch=avg_orders,
        avg_delivery_cost_per_order_inr=avg_fee,
        solo_delivery_benchmark_inr=solo_benchmark,
        student_savings_total_inr=student_savings,
        rider_trips_saved=rider_trips_saved,
        batches=batches,
        recent_audit_logs=[AuditLogOut.model_validate(l) for l in logs],
        pickup_tokens=pickup_tokens,
    )


@router.post("/api/ops/batches/{batch_id}/status", response_model=BatchSummaryOut)
async def advance_batch_status(
    batch_id: int,
    payload: AdvanceStatusRequest,
    db: AsyncSession = Depends(get_db),
) -> BatchSummaryOut:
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
    prev = batch.status
    batch.status = payload.status
    if payload.status in (BatchStatus.OPEN, BatchStatus.EXTENDED, BatchStatus.LOCKED):
        batch.rider_stage = 0
    elif payload.status == BatchStatus.PREPARING:
        batch.rider_stage = 1
    elif payload.status == BatchStatus.DISPATCHED:
        batch.rider_stage = 2
    elif payload.status in (BatchStatus.AT_POD, BatchStatus.COMPLETED):
        batch.rider_stage = 3

    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.RASADHARA_ENGINE,
            action="rasadhara.ops_status_transition",
            summary=f"Ops updated Batch #{batch.id} ({batch.restaurant_name}) status: {prev.value} → {payload.status.value}.",
            payload_json={"previous_status": prev.value, "new_status": payload.status.value},
        )
    )
    await db.commit()
    await db.refresh(batch)
    await invalidate_batch_caches()

    summary = serialize_batch(batch, pod)
    await ws_manager.broadcast_batch_update(
        batch.id,
        {
            "event": "BATCH_STATUS_UPDATED",
            "message": f"Batch #{batch.id} is now {payload.status.value}",
            "batch": summary.model_dump(mode="json"),
        },
    )
    return summary


@router.post("/api/demo/fill-batch/{batch_id}", response_model=BatchSummaryOut)
@router.post("/api/ops/demo/batch/{batch_id}/fill20", response_model=BatchSummaryOut)
async def demo_fill_batch_to_20(batch_id: int, db: AsyncSession = Depends(get_db)) -> BatchSummaryOut:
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
    if batch.status not in (BatchStatus.OPEN, BatchStatus.EXTENDED):
        batch.status = BatchStatus.OPEN

    prev_orders = batch.current_orders
    if batch.current_orders < 20:
        batch.current_orders = 20
    batch.pooled_fee_inr = 15

    existing_orders = (
        await db.execute(select(PodOrder).where(PodOrder.batch_id == batch.id))
    ).scalars().all()
    for o in existing_orders:
        if not o.student_rewards_applied:
            o.delivery_share_inr = 15

    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.RASADHARA_ENGINE,
            action="rasadhara.demo_fill_batch_20",
            summary=(
                f"Demo Fill 20/20: Batch #{batch.id} ({batch.restaurant_name}) advanced "
                f"{prev_orders} → {batch.current_orders} orders and unlocked ₹15 pooled delivery fee."
            ),
            payload_json={
                "previous_orders": prev_orders,
                "current_orders": batch.current_orders,
                "pooled_fee_inr": batch.pooled_fee_inr,
            },
        )
    )
    await db.commit()
    await db.refresh(batch)
    await invalidate_batch_caches()

    summary = serialize_batch(batch, pod)
    await ws_manager.broadcast_batch_update(
        batch.id,
        {
            "event": "DEMO_FILL_20",
            "message": f"Batch #{batch.id} hit {batch.current_orders}/20 orders — ₹15 delivery unlocked!",
            "batch": summary.model_dump(mode="json"),
        },
    )
    return summary


@router.post("/api/demo/underfill-batch/{batch_id}", response_model=BatchSummaryOut)
@router.post("/api/ops/demo/batch/{batch_id}/underfill", response_model=BatchSummaryOut)
async def demo_trigger_underfill(batch_id: int, db: AsyncSession = Depends(get_db)) -> BatchSummaryOut:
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
    batch.current_orders = 9
    batch.pooled_fee_inr = 20
    batch.status = BatchStatus.OPEN
    batch.rider_stage = 0
    batch.fallback_note = None
    existing_orders = (await db.execute(select(PodOrder).where(PodOrder.batch_id == batch.id))).scalars().all()
    for o in existing_orders:
        if not o.student_rewards_applied:
            o.delivery_share_inr = 20
    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.RASADHARA_ENGINE,
            action="rasadhara.demo_underfill_triggered",
            summary=f"Demo trigger set Batch #{batch.id} to 9/12 min orders for fallback simulation.",
            payload_json={"current_orders": 9, "min_orders": batch.min_orders},
        )
    )
    await db.commit()
    await db.refresh(batch)
    await invalidate_batch_caches()

    summary = serialize_batch(batch, pod)
    await ws_manager.broadcast_batch_update(
        batch.id,
        {
            "event": "DEMO_UNDERFILL",
            "message": f"Batch #{batch.id} set to 9/12 min orders",
            "batch": summary.model_dump(mode="json"),
        },
    )
    return summary


@router.post("/api/demo/advance-rider/{batch_id}", response_model=BatchSummaryOut)
async def demo_advance_rider_stage(batch_id: int, db: AsyncSession = Depends(get_db)) -> BatchSummaryOut:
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
    prev_stage = int(batch.rider_stage or 0)
    next_stage = min(3, prev_stage + 1)
    batch.rider_stage = next_stage

    stage_status_map = {
        0: BatchStatus.LOCKED,
        1: BatchStatus.PREPARING,
        2: BatchStatus.DISPATCHED,
        3: BatchStatus.AT_POD,
    }
    stage_labels = {
        0: "BATCH_LOCKED",
        1: "CRATE_PACKED",
        2: "EN_ROUTE",
        3: "ARRIVED_POD",
    }
    batch.status = stage_status_map[next_stage]

    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.RASADHARA_ENGINE,
            action="rasadhara.demo_advance_rider",
            summary=f"Corridor shuttle advanced for Batch #{batch.id}: stage {prev_stage} → {next_stage} ({stage_labels[next_stage]}).",
            payload_json={
                "previous_stage": prev_stage,
                "rider_stage": next_stage,
                "stage_label": stage_labels[next_stage],
                "status": batch.status.value,
            },
        )
    )
    await db.commit()
    await db.refresh(batch)
    await invalidate_batch_caches()

    summary = serialize_batch(batch, pod)
    await ws_manager.broadcast_batch_update(
        batch.id,
        {
            "event": "RIDER_STAGE_UPDATED",
            "rider_stage": next_stage,
            "stage_label": stage_labels[next_stage],
            "message": f"Batch #{batch.id} corridor stage → {stage_labels[next_stage]}",
            "batch": summary.model_dump(mode="json"),
        },
    )
    return summary


@router.post("/api/demo/reset")
@router.post("/api/ops/demo/reset")
async def demo_reset_state(db: AsyncSession = Depends(get_db)) -> dict:
    await db.execute(
        text(
            "TRUNCATE TABLE batch_audit_logs, pickup_tokens, order_items, pod_orders, city_run_batches, campus_pods RESTART IDENTITY CASCADE"
        )
    )
    await db.commit()
    res = await seed_database(db)
    await invalidate_batch_caches()
    await cache_service.delete(PODS_CACHE_KEY)
    batches = await list_batches(db)
    primary = next((b for b in batches if b.id == 1), batches[0] if batches else None)
    await ws_manager.broadcast_all(
        {
            "event": "DEMO_RESET",
            "message": "Parul University baseline state restored (14/20 orders, rider_stage=0, #PU-TAG-08 LOADED).",
            "batch": primary.model_dump(mode="json") if primary else None,
        }
    )
    return {"reset": True, **res}
