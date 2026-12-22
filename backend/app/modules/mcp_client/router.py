import secrets
from typing import Any, Dict, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.models.domain import AuditLayer, BatchAuditLog
from app.modules.mcp_client.provider import get_commerce_provider
from app.modules.mcp_client.swiggy_mcp import (
    DEFAULT_REDIRECT_URI,
    get_swiggy_mcp_client,
)

router = APIRouter(tags=["swiggy-mcp"])


def _frontend_redirect_base() -> str:
    return get_settings().FRONTEND_URL.strip().rstrip("/") + "/"


def require_admin_in_prod(
    x_admin_api_key: Optional[str] = Header(default=None, alias="X-Admin-Api-Key"),
    authorization: Optional[str] = Header(default=None),
) -> None:
    """Protect MCP auth mutation routes in production using ADMIN_API_KEY."""
    settings = get_settings()
    if not settings.is_production:
        return

    expected = settings.ADMIN_API_KEY.strip()
    candidate = (x_admin_api_key or "").strip()
    if not candidate and authorization and authorization.lower().startswith("bearer "):
        candidate = authorization[7:].strip()

    if not expected or not candidate or not secrets.compare_digest(candidate, expected):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: valid X-Admin-Api-Key header required in production.",
        )


@router.get("/api/mcp/status")
async def get_mcp_status() -> Dict[str, Any]:
    """Return live Swiggy MCP connection mode, discovered tool count, and active saved address."""
    client = get_swiggy_mcp_client()
    return client.get_status()


@router.get("/api/mcp/auth/start")
async def start_mcp_oauth(
    request: Request,
    json_only: bool = Query(default=False),
    _: None = Depends(require_admin_in_prod),
) -> Any:
    """Initiate OAuth 2.1 + PKCE flow against Swiggy Food MCP and redirect to sign-in."""
    client = get_swiggy_mcp_client()
    try:
        callback_uri = str(request.url_for("mcp_oauth_callback")) or DEFAULT_REDIRECT_URI
    except Exception:
        callback_uri = DEFAULT_REDIRECT_URI
    try:
        auth_url = await client.start_oauth_flow(redirect_uri=callback_uri)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not start Swiggy MCP OAuth flow: {exc}",
        ) from exc

    if json_only:
        return {"auth_url": auth_url}
    return RedirectResponse(url=auth_url, status_code=302)


@router.get("/api/mcp/auth/callback", name="mcp_oauth_callback")
async def mcp_oauth_callback(
    code: Optional[str] = Query(default=None),
    state: Optional[str] = Query(default=None),
    iss: Optional[str] = Query(default=None),
    error: Optional[str] = Query(default=None),
    error_description: Optional[str] = Query(default=None),
    _: None = Depends(require_admin_in_prod),
) -> RedirectResponse:
    """Complete OAuth 2.1 PKCE token exchange, run tools/list + get_addresses, and return to UI."""
    frontend_url = _frontend_redirect_base()
    if error or not code:
        msg = error_description or error or "Missing authorization code"
        return RedirectResponse(
            url=f"{frontend_url}?mcp_error={quote(msg)}",
            status_code=302,
        )

    client = get_swiggy_mcp_client()
    try:
        await client.complete_oauth_callback(code=code, state=state, iss=iss)
    except Exception as exc:
        return RedirectResponse(
            url=f"{frontend_url}?mcp_error={quote(str(exc))}",
            status_code=302,
        )
    return RedirectResponse(url=frontend_url, status_code=302)


@router.post("/api/mcp/auth/disconnect")
async def disconnect_mcp(_: None = Depends(require_admin_in_prod)) -> Dict[str, Any]:
    """Clear stored Swiggy MCP OAuth tokens and revert cleanly to SEED_FALLBACK."""
    client = get_swiggy_mcp_client()
    return await client.disconnect()


@router.get("/api/mcp/restaurants/{restaurant_id}/menu")
async def get_live_mcp_restaurant_menu(
    restaurant_id: str,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    """Fetch on-demand Swiggy restaurant menu (get_restaurant_menu), cached in Redis for 1800s."""
    provider = get_commerce_provider()
    menu, trace = await provider.get_menu(restaurant_id)
    if menu is None:
        raise HTTPException(status_code=404, detail=f"Restaurant {restaurant_id} menu not found")
    if trace.layer == "SWIGGY_MCP" and trace.status == "OK_LIVE_MCP" and trace.cache == "MISS":
        db.add(
            BatchAuditLog(
                batch_id=None,
                layer=AuditLayer.SWIGGY_MCP,
                action="get_restaurant_menu",
                summary=f"Live Swiggy MCP menu for {menu.get('restaurant_name', restaurant_id)} ({trace.latency_ms} ms)",
                payload_json=trace.model_dump(mode="json"),
            )
        )
        await db.commit()
    return {"restaurant": menu, "mcp_trace": trace}
