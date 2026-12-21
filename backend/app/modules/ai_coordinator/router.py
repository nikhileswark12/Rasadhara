from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.modules.ai_coordinator.service import discover_ai_combos
from app.modules.mcp_client.provider import get_commerce_provider
from app.schemas.common import AIDiscoverRequest, AIDiscoverResponse

router = APIRouter(tags=["ai-coordinator"])


@router.post("/api/ai/discover", response_model=AIDiscoverResponse)
@router.post("/api/ai-coordinator/discover", response_model=AIDiscoverResponse)
async def ai_discover(
    payload: AIDiscoverRequest,
    db: AsyncSession = Depends(get_db),
) -> AIDiscoverResponse:
    provider = get_commerce_provider()
    return await discover_ai_combos(db, payload, provider)
