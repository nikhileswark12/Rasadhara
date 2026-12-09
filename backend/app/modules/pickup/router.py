from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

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
    utcnow,
)
from app.modules.batch_engine.service import serialize_batch
from app.modules.mcp_client.provider import get_commerce_provider
from app.schemas.common import (
    MCPTraceEntry,
    PickupTokenOut,
    PickupVerifyRequest,
    PickupVerifyResponse,
)

router = APIRouter(tags=["pickup"])


def _build_corridor_stages(batch: CityRunBatch, pod: CampusPod) -> List[Dict[str, Any]]:
    status = batch.status
    stage_idx = 0
    if status in (BatchStatus.LOCKED, BatchStatus.PREPARING):
        stage_idx = 1
    elif status == BatchStatus.DISPATCHED:
        stage_idx = 2
    elif status in (BatchStatus.AT_POD, BatchStatus.COMPLETED):
        stage_idx = 3

    return [
        {
            "key": "BATCH_AGGREGATING",
            "title": "Campus Pod Demand Pooling",
            "subtitle": f"{batch.current_orders}/{batch.target_orders} orders locked at {pod.short_name}",
            "completed": stage_idx >= 1 or batch.current_orders >= batch.min_orders,
            "active": stage_idx == 0,
        },
        {
            "key": "KITCHEN_PREP",
            "title": "Vadodara Kitchen Bulk Prep",
            "subtitle": f"{batch.restaurant_name} ({batch.restaurant_area}) packing segregated Veg/Non-Veg crates",
            "completed": stage_idx >= 2,
            "active": stage_idx == 1,
        },
        {
            "key": "CORRIDOR_TRANSIT",
            "title": f"Ajwa–Waghodia Corridor ({batch.distance_km} km)",
            "subtitle": "Single dedicated rider shuttle en route to Parul University",
            "completed": stage_idx >= 3,
            "active": stage_idx == 2,
        },
        {
            "key": "POD_HANDOVER",
            "title": f"At Pod • {pod.drop_landmark}",
            "subtitle": "Scan QR token or enter 4-digit PIN for thermal crate handover",
            "completed": status == BatchStatus.COMPLETED,
            "active": stage_idx == 3 and status != BatchStatus.COMPLETED,
        },
    ]


@router.get("/api/pickup/{batch_id}")
async def get_pickup_tracking(batch_id: int, db: AsyncSession = Depends(get_db)) -> Dict[str, Any]:
    batch = (
        await db.execute(
            select(CityRunBatch)
            .where(CityRunBatch.id == batch_id)
            .options(selectinload(CityRunBatch.pod))
        )
    ).scalar_one_or_none()
    if batch is None:
        raise HTTPException(status_code=404, detail=f"Batch {batch_id} not found")

    tokens_rows = (
        await db.execute(
            select(PickupToken, PodOrder)
            .join(PodOrder, PickupToken.pod_order_id == PodOrder.id)
            .where(PickupToken.batch_id == batch_id)
            .order_by(PickupToken.id.asc())
        )
    ).all()

    provider = get_commerce_provider()
    tracking_info, mcp_trace = await provider.get_order_tracking(batch.mcp_cart_ref or f"SWG-BATCH-{batch.id}")

    tokens = [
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

    return {
        "batch": serialize_batch(batch, batch.pod),
        "pod": {
            "code": batch.pod.code,
            "name": batch.pod.name,
            "drop_landmark": batch.pod.drop_landmark,
        },
        "stages": _build_corridor_stages(batch, batch.pod),
        "tokens": tokens,
        "mcp_tracking": tracking_info,
        "mcp_trace": mcp_trace,
    }


@router.post("/api/pickup/verify", response_model=PickupVerifyResponse)
async def verify_pickup_token(
    payload: PickupVerifyRequest,
    db: AsyncSession = Depends(get_db),
) -> PickupVerifyResponse:
    if not payload.token_code and not payload.qr_hash and not payload.handover_pin:
        raise HTTPException(
            status_code=400,
            detail="Provide token_code, qr_hash, or 4-digit handover_pin to verify pickup.",
        )

    stmt = select(PickupToken, PodOrder).join(PodOrder, PickupToken.pod_order_id == PodOrder.id)
    if payload.token_code and payload.token_code.strip():
        normalized = payload.token_code.strip().upper()
        if not normalized.startswith("#"):
            normalized = f"#{normalized}"
        stmt = stmt.where(PickupToken.token_code == normalized)
    elif payload.qr_hash and payload.qr_hash.strip():
        stmt = stmt.where(PickupToken.qr_hash == payload.qr_hash.strip())
    else:
        stmt = stmt.where(PickupToken.handover_pin == payload.handover_pin.strip())

    row = (await db.execute(stmt)).first()
    if row is None:
        return PickupVerifyResponse(
            verified=False,
            already_collected=False,
            message="Invalid pickup token or QR hash. No matching student crate assignment found.",
        )

    token, order = row
    if payload.handover_pin and payload.handover_pin.strip() != token.handover_pin:
        return PickupVerifyResponse(
            verified=False,
            already_collected=False,
            message=f"PIN mismatch for {token.token_code}. Expected 4-digit student handover PIN.",
            batch_id=token.batch_id,
        )

    already = token.collected_at is not None
    if not already:
        token.collected_at = utcnow()
        db.add(
            BatchAuditLog(
                batch_id=token.batch_id,
                layer=AuditLayer.RASADHARA_ENGINE,
                action="rasadhara.pickup_verified",
                summary=f"Handover verified for {token.token_code} ({order.student_name}, {order.bhawan_room}) from {token.crate_label}.",
                payload_json={
                    "token_code": token.token_code,
                    "pod_order_id": order.id,
                    "crate_label": token.crate_label,
                    "collected_at": token.collected_at.isoformat(),
                },
            )
        )
        await db.commit()
        await db.refresh(token)

        batch = (await db.execute(select(CityRunBatch).where(CityRunBatch.id == token.batch_id))).scalar_one()
        pod = (await db.execute(select(CampusPod).where(CampusPod.id == batch.pod_id))).scalar_one()
        await ws_manager.broadcast_batch_update(
            batch.id,
            {
                "event": "PICKUP_COLLECTED",
                "token_code": token.token_code,
                "batch": serialize_batch(batch, pod).model_dump(mode="json"),
            },
        )

    token_out = PickupTokenOut(
        id=token.id,
        batch_id=token.batch_id,
        pod_order_id=token.pod_order_id,
        token_code=token.token_code,
        qr_hash=token.qr_hash,
        handover_pin=token.handover_pin,
        crate_label=token.crate_label,
        collected_at=token.collected_at,
        student_name=order.student_name,
        bhawan_room=order.bhawan_room,
    )

    trace = MCPTraceEntry(
        layer="RASADHARA_ENGINE",
        provider="RasadharaPickupVerifier",
        tool="rasadhara.verify_pickup_handover",
        status="ALREADY_COLLECTED" if already else "VERIFIED_AND_MARKED_COLLECTED",
        latency_ms=9,
        request={"token_code": token.token_code, "pin_checked": bool(payload.handover_pin)},
        response_preview={
            "student_name": order.student_name,
            "crate_label": token.crate_label,
            "collected_at": token.collected_at.isoformat() if token.collected_at else None,
        },
        timestamp=utcnow().isoformat(),
    )

    return PickupVerifyResponse(
        verified=True,
        already_collected=already,
        message=(
            f"Token {token.token_code} was already collected at {token.collected_at.strftime('%H:%M UTC')}."
            if already
            else f"Verified {token.token_code} for {order.student_name} ({order.bhawan_room}). Hand over from {token.crate_label}."
        ),
        token=token_out,
        batch_id=token.batch_id,
        student_name=order.student_name,
        bhawan_room=order.bhawan_room,
        trace=trace,
    )
