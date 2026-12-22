from contextlib import asynccontextmanager
from typing import Dict

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.cache import cache_service
from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.modules.ai_coordinator.router import router as ai_router
from app.modules.batch_engine.router import router as batch_router
from app.modules.mcp_client.router import router as mcp_router
from app.modules.mcp_client.swiggy_mcp import get_swiggy_mcp_client
from app.modules.ops.router import router as ops_router
from app.modules.pickup.router import router as pickup_router
from app.modules.pod_cart.router import router as pod_cart_router
from app.seed import seed_database

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    await cache_service.connect()
    async with AsyncSessionLocal() as session:
        try:
            await seed_database(session)
        except Exception:
            # Allow app import/tests when migrations haven't run yet
            await session.rollback()
        try:
            await get_swiggy_mcp_client().bootstrap_tokens_from_db(db=session)
        except Exception:
            await session.rollback()
    try:
        yield
    finally:
        await get_swiggy_mcp_client().close_session()
        await cache_service.close()


app = FastAPI(
    title="Rasadhara × Swiggy API",
    description="Campus food demand-aggregation and scheduled fulfilment prototype for Swiggy Food for Thought 2.0",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(batch_router)
app.include_router(pod_cart_router)
app.include_router(pickup_router)
app.include_router(ai_router)
app.include_router(ops_router)
app.include_router(mcp_router)


@app.get("/health")
async def health_check() -> Dict[str, str]:
    db_status = "error"
    try:
        async with AsyncSessionLocal() as session:
            await session.execute(text("SELECT 1"))
            db_status = "ok"
    except Exception:
        db_status = "error"

    redis_ok = await cache_service.ping_ok()
    redis_status = "ok" if redis_ok else cache_service.backend_name
    mcp_status = get_swiggy_mcp_client().get_status()["mode"]
    return {
        "status": "ok" if db_status == "ok" else "degraded",
        "db": db_status,
        "redis": redis_status,
        "mcp": mcp_status,
        "service": "rasadhara",
        "tagline": "har boond me ek kahani",
    }
