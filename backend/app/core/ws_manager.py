from collections import defaultdict
from typing import Any, Dict, Set

from fastapi import WebSocket


class BatchWebSocketManager:
    """Manages active WebSocket subscribers grouped by batch_id."""

    def __init__(self) -> None:
        self._connections: Dict[int, Set[WebSocket]] = defaultdict(set)

    async def connect(self, batch_id: int, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections[batch_id].add(websocket)

    def disconnect(self, batch_id: int, websocket: WebSocket) -> None:
        conns = self._connections.get(batch_id)
        if conns and websocket in conns:
            conns.remove(websocket)
            if not conns:
                self._connections.pop(batch_id, None)

    async def broadcast_batch_update(self, batch_id: int, payload: Dict[str, Any]) -> None:
        conns = list(self._connections.get(batch_id, set()))
        dead: list[WebSocket] = []
        for ws in conns:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(batch_id, ws)

    async def broadcast_all(self, payload: Dict[str, Any]) -> None:
        for batch_id in list(self._connections.keys()):
            await self.broadcast_batch_update(batch_id, payload)


ws_manager = BatchWebSocketManager()
