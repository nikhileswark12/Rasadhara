import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.ws_manager import ws_manager
from app.models.domain import AuditLayer, BatchAuditLog, CampusPod, CityRunBatch, PaymentStatus, PodOrder
from app.modules.batch_engine.service import serialize_batch, serialize_order
from app.schemas.common import PodOrderOut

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
