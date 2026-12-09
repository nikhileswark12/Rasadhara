from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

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
from app.modules.batch_engine.service import list_batches, serialize_batch
from app.schemas.common import AuditLogOut, BatchSummaryOut, OpsOverviewOut, PickupTokenOut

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
        PickupTokenOut(
            id=t.id,
            batch_id=t.batch_id,
            pod_order_id=t.pod_order_id,
            token_code=t.token_code,
            qr_hash=t.qr_hash,
            handover_pin=t.handover_pin,
            crate_label=t.crate_label,
            collected_at=t.collected_at,
            student_name=o.student_name,
            bhawan_room=o.bhawan_room,
        )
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
