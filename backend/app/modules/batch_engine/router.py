from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.ws_manager import ws_manager
from app.modules.batch_engine.service import (
    apply_batch_fallback,
    get_batch_detail,
    join_batch_locked,
    list_batches,
    list_pods,
    simulate_neighbor_order,
)
from app.modules.mcp_client.provider import get_commerce_provider
from app.schemas.common import (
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
    pods = await list_pods(db)
    return [CampusPodOut.model_validate(p) for p in pods]


@router.get("/api/batches", response_model=List[BatchSummaryOut])
async def get_batches(
    pod_code: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> List[BatchSummaryOut]:
    return await list_batches(db, pod_code=pod_code)


@router.get("/api/batches/{batch_id}", response_model=BatchDetailOut)
async def get_batch(batch_id: int, db: AsyncSession = Depends(get_db)) -> BatchDetailOut:
    return await get_batch_detail(db, batch_id)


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
async def get_restaurant_menu(restaurant_id: str) -> Dict[str, Any]:
    provider = get_commerce_provider()
    menu, trace = await provider.get_menu(restaurant_id)
    if menu is None:
        raise HTTPException(status_code=404, detail=f"Restaurant {restaurant_id} not found")
    return {"restaurant": menu, "mcp_trace": trace}


@router.websocket("/ws/batches/{batch_id}")
async def batch_websocket(batch_id: int, websocket: WebSocket) -> None:
    await ws_manager.connect(batch_id, websocket)
    try:
        while True:
            # Keep connection alive; ignore client pings or echo ack
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"event": "PONG", "batch_id": batch_id})
    except WebSocketDisconnect:
        ws_manager.disconnect(batch_id, websocket)
