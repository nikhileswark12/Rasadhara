import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.ws_manager import ws_manager
from app.models.domain import AuditLayer, BatchAuditLog, CampusPod, CityRunBatch, PaymentStatus, PodOrder
from app.modules.batch_engine.service import invalidate_batch_caches, serialize_batch, serialize_order
from app.schemas.common import PodOrderOut, RewardsToggleRequest, RewardsToggleResponse

router = APIRouter(tags=["pod-cart"])


async def _update_payment_status(
    db: AsyncSession,
    order_id: int,
    target_status: PaymentStatus,
    action_name: str,
    summary_text: str,
) -> PodOrderOut:
    order = (
        await db.execute(
            select(PodOrder)
            .where(PodOrder.id == order_id)
            .options(selectinload(PodOrder.items), selectinload(PodOrder.pickup_token))
        )
    ).scalar_one_or_none()
    if order is None:
        raise HTTPException(status_code=404, detail=f"Order {order_id} not found")

    batch = (await db.execute(select(CityRunBatch).where(CityRunBatch.id == order.batch_id))).scalar_one()
    pod = (await db.execute(select(CampusPod).where(CampusPod.id == batch.pod_id))).scalar_one()

    order.payment_status = target_status
    if not order.upi_ref:
        order.upi_ref = f"UPI-{pod.code[:3]}-{uuid.uuid4().hex[:6].upper()}"

    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.RASADHARA_ENGINE,
            action=action_name,
            summary=summary_text.format(
                student=order.student_name,
                amount=order.food_subtotal_inr + order.delivery_share_inr,
                upi_ref=order.upi_ref,
            ),
            payload_json={
                "order_id": order.id,
                "payment_status": target_status.value,
                "upi_ref": order.upi_ref,
            },
        )
    )
    await db.commit()
    await db.refresh(order)
    await invalidate_batch_caches()

    await ws_manager.broadcast_batch_update(
        batch.id,
        {
            "event": "PAYMENT_STATUS_UPDATED",
            "order_id": order.id,
            "payment_status": target_status.value,
            "batch": serialize_batch(batch, pod).model_dump(mode="json"),
        },
    )
    return serialize_order(order, batch.solo_fee_inr)


@router.post("/api/orders/{order_id}/upi-split", response_model=PodOrderOut)
async def send_upi_split(order_id: int, db: AsyncSession = Depends(get_db)) -> PodOrderOut:
    return await _update_payment_status(
        db,
        order_id,
        PaymentStatus.UPI_SENT,
        "rasadhara.upi_split_sent",
        "Simulated UPI collect request (₹{amount}) sent to {student} [{upi_ref}].",
    )


@router.post("/api/orders/{order_id}/mark-paid", response_model=PodOrderOut)
async def mark_order_paid(order_id: int, db: AsyncSession = Depends(get_db)) -> PodOrderOut:
    return await _update_payment_status(
        db,
        order_id,
        PaymentStatus.PAID,
        "rasadhara.upi_payment_confirmed",
        "Payment settled for {student} (₹{amount}, ref {upi_ref}).",
    )


@router.patch("/api/orders/{order_id}/rewards", response_model=RewardsToggleResponse)
async def toggle_student_rewards(
    order_id: int,
    payload: RewardsToggleRequest,
    db: AsyncSession = Depends(get_db),
) -> RewardsToggleResponse:
    order = (
        await db.execute(
            select(PodOrder)
            .where(PodOrder.id == order_id)
            .with_for_update()
            .options(selectinload(PodOrder.items), selectinload(PodOrder.pickup_token))
        )
    ).scalar_one_or_none()
    if order is None:
        raise HTTPException(status_code=404, detail=f"Order {order_id} not found")

    batch = (await db.execute(select(CityRunBatch).where(CityRunBatch.id == order.batch_id))).scalar_one()
    pod = (await db.execute(select(CampusPod).where(CampusPod.id == batch.pod_id))).scalar_one()

    order.student_rewards_applied = payload.applied
    order.delivery_share_inr = 0 if payload.applied else batch.pooled_fee_inr

    db.add(
        BatchAuditLog(
            batch_id=batch.id,
            layer=AuditLayer.RASADHARA_ENGINE,
            action="rasadhara.student_rewards_toggled",
            summary=(
                f"Swiggy Student Rewards {'applied (₹0 delivery fee)' if payload.applied else f'removed (₹{batch.pooled_fee_inr} pooled fee)'} "
                f"for {order.student_name} (#{order.id})."
            ),
            payload_json={
                "order_id": order.id,
                "student_rewards_applied": payload.applied,
                "delivery_share_inr": order.delivery_share_inr,
                "total_payable_inr": order.food_subtotal_inr + order.delivery_share_inr,
            },
        )
    )
    await db.commit()
    await db.refresh(order)
    await invalidate_batch_caches()

    batch_orders = list(
        (
            await db.execute(
                select(PodOrder)
                .where(PodOrder.batch_id == batch.id)
                .options(selectinload(PodOrder.items), selectinload(PodOrder.pickup_token))
                .order_by(PodOrder.id.asc())
            )
        )
        .scalars()
        .all()
    )

    batch_summary = serialize_batch(batch, pod)
    orders_out = [serialize_order(o, batch.solo_fee_inr) for o in batch_orders]
    order_out = next((o for o in orders_out if o.id == order.id), serialize_order(order, batch.solo_fee_inr))

    await ws_manager.broadcast_batch_update(
        batch.id,
        {
            "event": "REWARDS_UPDATED",
            "order_id": order.id,
            "student_rewards_applied": payload.applied,
            "message": f"Swiggy Student Rewards {'enabled' if payload.applied else 'disabled'} for {order.student_name}.",
            "batch": batch_summary.model_dump(mode="json"),
        },
    )

    return RewardsToggleResponse(
        order=order_out,
        batch=batch_summary,
        orders=orders_out,
    )
