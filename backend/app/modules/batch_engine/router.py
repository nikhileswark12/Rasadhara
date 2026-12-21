import asyncio
import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.ws_manager import ws_manager
from app.models.domain import AuditLayer, BatchAuditLog
from app.modules.batch_engine.service import (
    apply_batch_fallback,
    get_batch_crates,
    get_batch_detail,
    join_batch_locked,
    list_batches,
    list_pods,
    simulate_neighbor_order,
)
from app.modules.mcp_client.provider import get_commerce_provider
from app.schemas.common import (
    BatchCratesResponse,
    BatchDetailOut,
    BatchSummaryOut,
    CampusPodOut,
    FallbackRequest,
    FallbackResponse,
    JoinBatchRequest,
    JoinBatchResponse,
    SimulateOrderRequest,
)

router = APIRouter(tags=["batches"])


@router.get("/api/pods", response_model=List[CampusPodOut])
async def get_campus_pods(db: AsyncSession = Depends(get_db)) -> List[CampusPodOut]:
    return await list_pods(db)


@router.get("/api/batches", response_model=List[BatchSummaryOut])
async def get_batches(
    pod_code: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> List[BatchSummaryOut]:
    return await list_batches(db, pod_code=pod_code)


@router.get("/api/batches/{batch_id}", response_model=BatchDetailOut)
async def get_batch(batch_id: int, db: AsyncSession = Depends(get_db)) -> BatchDetailOut:
    return await get_batch_detail(db, batch_id)


@router.get("/api/batches/{batch_id}/crates", response_model=BatchCratesResponse)
async def get_crates_for_batch(batch_id: int, db: AsyncSession = Depends(get_db)) -> BatchCratesResponse:
    return await get_batch_crates(db, batch_id)


@router.post("/api/batches/{batch_id}/join", response_model=JoinBatchResponse)
async def join_batch(
    batch_id: int,
    payload: JoinBatchRequest,
    db: AsyncSession = Depends(get_db),
) -> JoinBatchResponse:
    provider = get_commerce_provider()
    return await join_batch_locked(db, batch_id, payload, provider)


@router.post("/api/batches/{batch_id}/simulate-neighbor", response_model=JoinBatchResponse)
async def simulate_neighbor(
    batch_id: int,
    payload: Optional[SimulateOrderRequest] = None,
    db: AsyncSession = Depends(get_db),
) -> JoinBatchResponse:
    provider = get_commerce_provider()
    return await simulate_neighbor_order(db, batch_id, payload, provider)


@router.post("/api/batches/{batch_id}/fallback", response_model=FallbackResponse)
async def fallback_batch(
    batch_id: int,
    payload: FallbackRequest,
    db: AsyncSession = Depends(get_db),
) -> FallbackResponse:
    return await apply_batch_fallback(db, batch_id, payload)


@router.get("/api/restaurants/{restaurant_id}/menu")
async def get_restaurant_menu(
    restaurant_id: str,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    provider = get_commerce_provider()
    menu, trace = await provider.get_menu(restaurant_id)
    if menu is None:
        raise HTTPException(status_code=404, detail=f"Restaurant {restaurant_id} not found")
    if trace.layer == "SWIGGY_MCP" and trace.status == "OK_LIVE_MCP":
        db.add(
            BatchAuditLog(
                batch_id=None,
                layer=AuditLayer.SWIGGY_MCP,
                action=trace.tool,
                summary=f"Live Swiggy MCP {trace.tool} ({trace.latency_ms} ms)",
                payload_json={
                    "source": "SWIGGY_MCP",
                    "tool": trace.tool,
                    "latency_ms": trace.latency_ms,
                    "response_snippet": trace.response_preview,
                    "timestamp": trace.timestamp,
                },
            )
        )
        await db.commit()
    return {"restaurant": menu, "mcp_trace": trace}


@router.websocket("/ws/batches/{batch_id}")
async def batch_websocket(batch_id: int, websocket: WebSocket) -> None:
    await ws_manager.connect(batch_id, websocket)
    try:
        await websocket.send_json({"event": "CONNECTED", "batch_id": batch_id})
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=30.0)
            except asyncio.TimeoutError:
                # Server heartbeat keepalive to prevent idle drops
                await websocket.send_json({"event": "KEEPALIVE", "batch_id": batch_id})
                continue

            is_ping = msg == "ping"
            if not is_ping and msg.startswith("{"):
                try:
                    parsed = json.loads(msg)
                    is_ping = parsed.get("type") == "ping" or parsed.get("event") == "PING"
                except json.JSONDecodeError:
                    pass
            if is_ping:
                await websocket.send_json({"event": "PONG", "type": "pong", "batch_id": batch_id})
    except (WebSocketDisconnect, asyncio.CancelledError, RuntimeError):
        pass
    finally:
        ws_manager.disconnect(batch_id, websocket)
