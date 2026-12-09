import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Protocol, Tuple

import httpx

from app.core.config import get_settings
from app.modules.mcp_client.catalog import VADODARA_RESTAURANTS
from app.schemas.common import MCPTraceEntry


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _make_trace(
    provider: str,
    tool: str,
    status: str,
    latency_ms: int,
    request: Dict[str, Any],
    response_preview: Dict[str, Any],
) -> MCPTraceEntry:
    return MCPTraceEntry(
        layer="SWIGGY_MCP",
        provider=provider,
        tool=tool,
        status=status,
        latency_ms=latency_ms,
        request=request,
        response_preview=response_preview,
        timestamp=_now_iso(),
    )


class CommerceProvider(Protocol):
    """Protocol strictly isolating Swiggy Food MCP primitives from Rasadhara orchestration."""

    async def discover_restaurants(
        self,
        area: str = "Parul University, Waghodia",
        dietary_tags: Optional[List[str]] = None,
        max_budget_inr: Optional[int] = None,
        cuisine_keywords: Optional[List[str]] = None,
    ) -> Tuple[List[Dict[str, Any]], MCPTraceEntry]: ...

    async def get_menu(self, restaurant_id: str) -> Tuple[Optional[Dict[str, Any]], MCPTraceEntry]: ...

    async def create_base_cart(
        self,
        restaurant_id: str,
        items: List[Dict[str, Any]],
        pod_code: str,
    ) -> Tuple[Dict[str, Any], MCPTraceEntry]: ...

    async def get_order_tracking(self, mcp_order_ref: str) -> Tuple[Dict[str, Any], MCPTraceEntry]: ...


class VadodaraSeedProvider:
    """Deterministic fallback CommerceProvider backed by curated Vadodara/Waghodia Swiggy catalog."""

    provider_name = "VadodaraSeedProvider"

    async def discover_restaurants(
        self,
        area: str = "Parul University, Waghodia",
        dietary_tags: Optional[List[str]] = None,
        max_budget_inr: Optional[int] = None,
        cuisine_keywords: Optional[List[str]] = None,
    ) -> Tuple[List[Dict[str, Any]], MCPTraceEntry]:
        t0 = time.perf_counter()
        req = {
            "delivery_area": area,
            "dietary_tags": dietary_tags or [],
            "max_budget_inr": max_budget_inr,
            "cuisine_keywords": cuisine_keywords or [],
        }
        results: List[Dict[str, Any]] = []
        tags_set = {t.upper() for t in (dietary_tags or [])}
        kw_list = [k.lower() for k in (cuisine_keywords or []) if k]

        for rest in VADODARA_RESTAURANTS:
            if tags_set:
                rest_tags = {t.upper() for t in rest["dietary_tags"]}
                menu_tags = {m["dietary_tag"].upper() for m in rest["menu"]}
                if not (tags_set & (rest_tags | menu_tags)):
                    continue
            if max_budget_inr is not None:
                if not any(m["unit_price_inr"] <= max_budget_inr for m in rest["menu"]):
                    continue
            if kw_list:
                haystack = " ".join(
                    [
                        rest["restaurant_name"],
                        rest["restaurant_area"],
                        " ".join(rest["cuisine_tags"]),
                        " ".join(m["item_name"] + " " + " ".join(m["keywords"]) for m in rest["menu"]),
                    ]
                ).lower()
                if not any(kw in haystack for kw in kw_list):
                    continue
            results.append(rest)

        if not results:
            results = list(VADODARA_RESTAURANTS)

        latency = max(8, int((time.perf_counter() - t0) * 1000) + 12)
        trace = _make_trace(
            provider=self.provider_name,
            tool="swiggy_mcp.discover_restaurants",
            status="OK_SEED_CATALOG",
            latency_ms=latency,
            request=req,
            response_preview={
                "matched_count": len(results),
                "restaurants": [r["restaurant_name"] for r in results],
            },
        )
        return results, trace

    async def get_menu(self, restaurant_id: str) -> Tuple[Optional[Dict[str, Any]], MCPTraceEntry]:
        t0 = time.perf_counter()
        match = next((r for r in VADODARA_RESTAURANTS if r["restaurant_id"] == restaurant_id), None)
        latency = max(6, int((time.perf_counter() - t0) * 1000) + 9)
        trace = _make_trace(
            provider=self.provider_name,
            tool="swiggy_mcp.get_menu",
            status="OK" if match else "NOT_FOUND",
            latency_ms=latency,
            request={"restaurant_id": restaurant_id},
            response_preview={
                "restaurant_name": match["restaurant_name"] if match else None,
                "item_count": len(match["menu"]) if match else 0,
            },
        )
        return match, trace

    async def create_base_cart(
        self,
        restaurant_id: str,
        items: List[Dict[str, Any]],
        pod_code: str,
    ) -> Tuple[Dict[str, Any], MCPTraceEntry]:
        t0 = time.perf_counter()
        cart_ref = f"SWG-MCP-{pod_code[:3]}-{uuid.uuid4().hex[:6].upper()}"
        order_ref = f"SWG-ORD-{uuid.uuid4().hex[:6].upper()}"
        subtotal = sum(int(i.get("unit_price_inr", 0)) * int(i.get("quantity", 1)) for i in items)
        latency = max(11, int((time.perf_counter() - t0) * 1000) + 14)
        cart_payload = {
            "mcp_cart_ref": cart_ref,
            "mcp_order_ref": order_ref,
            "restaurant_id": restaurant_id,
            "item_count": sum(int(i.get("quantity", 1)) for i in items),
            "base_food_subtotal_inr": subtotal,
            "note": "Base Swiggy commerce cart only; pod fee splitting handled by RASADHARA_ENGINE.",
        }
        trace = _make_trace(
            provider=self.provider_name,
            tool="swiggy_mcp.create_base_cart",
            status="OK",
            latency_ms=latency,
            request={"restaurant_id": restaurant_id, "pod_code": pod_code, "items": items},
            response_preview=cart_payload,
        )
        return cart_payload, trace

    async def get_order_tracking(self, mcp_order_ref: str) -> Tuple[Dict[str, Any], MCPTraceEntry]:
        t0 = time.perf_counter()
        payload = {
            "mcp_order_ref": mcp_order_ref,
            "kitchen_state": "PACKED_FOR_CORRIDOR_DISPATCH",
            "corridor": "Ajwa Ring Road -> Waghodia -> Parul University Gate",
        }
        latency = max(7, int((time.perf_counter() - t0) * 1000) + 10)
        trace = _make_trace(
            provider=self.provider_name,
            tool="swiggy_mcp.get_order_tracking",
            status="OK",
            latency_ms=latency,
            request={"mcp_order_ref": mcp_order_ref},
            response_preview=payload,
        )
        return payload, trace


class LiveSwiggyMCPProvider:
    """Calls SWIGGY_MCP_URL over HTTP/JSON-RPC and falls back safely to VadodaraSeedProvider."""

    provider_name = "LiveSwiggyMCPProvider"

    def __init__(
        self,
        mcp_url: str,
        mcp_token: str = "",
        fallback: Optional[VadodaraSeedProvider] = None,
    ) -> None:
        self.mcp_url = mcp_url
        self.mcp_token = mcp_token
        self.fallback = fallback or VadodaraSeedProvider()

    async def _call_live_tool(self, tool_name: str, arguments: Dict[str, Any]) -> Tuple[Optional[Dict[str, Any]], int, Optional[str]]:
        t0 = time.perf_counter()
        headers: Dict[str, str] = {"Content-Type": "application/json"}
        if self.mcp_token:
            headers["Authorization"] = f"Bearer {self.mcp_token}"
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.post(
                    self.mcp_url,
                    headers=headers,
                    json={
                        "jsonrpc": "2.0",
                        "id": str(uuid.uuid4()),
                        "method": "tools/call",
                        "params": {"name": tool_name, "arguments": arguments},
                    },
                )
                latency = int((time.perf_counter() - t0) * 1000)
                if resp.status_code == 200:
                    data = resp.json()
                    if "result" in data:
                        return data["result"], latency, None
                return None, latency, f"HTTP {resp.status_code}: {resp.text[:120]}"
        except Exception as exc:
            latency = int((time.perf_counter() - t0) * 1000)
            return None, latency, str(exc)

    async def discover_restaurants(
        self,
        area: str = "Parul University, Waghodia",
        dietary_tags: Optional[List[str]] = None,
        max_budget_inr: Optional[int] = None,
        cuisine_keywords: Optional[List[str]] = None,
    ) -> Tuple[List[Dict[str, Any]], MCPTraceEntry]:
        req = {
            "area": area,
            "dietary_tags": dietary_tags or [],
            "max_budget_inr": max_budget_inr,
            "cuisine_keywords": cuisine_keywords or [],
        }
        live_res, latency, err = await self._call_live_tool("search_restaurants", req)
        if live_res and isinstance(live_res.get("restaurants"), list):
            trace = _make_trace(
                provider=self.provider_name,
                tool="swiggy_mcp.discover_restaurants",
                status="OK_LIVE_MCP",
                latency_ms=latency,
                request=req,
                response_preview={"matched_count": len(live_res["restaurants"])},
            )
            return live_res["restaurants"], trace

        results, fb_trace = await self.fallback.discover_restaurants(area, dietary_tags, max_budget_inr, cuisine_keywords)
        fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
        fb_trace.status = f"FALLBACK_AFTER_MCP_ERR ({err or 'unavailable'})"
        return results, fb_trace

    async def get_menu(self, restaurant_id: str) -> Tuple[Optional[Dict[str, Any]], MCPTraceEntry]:
        live_res, latency, err = await self._call_live_tool("get_restaurant_menu", {"restaurant_id": restaurant_id})
        if live_res and isinstance(live_res.get("menu"), list):
            trace = _make_trace(
                provider=self.provider_name,
                tool="swiggy_mcp.get_menu",
                status="OK_LIVE_MCP",
                latency_ms=latency,
                request={"restaurant_id": restaurant_id},
                response_preview={"item_count": len(live_res["menu"])},
            )
            return live_res, trace

        menu, fb_trace = await self.fallback.get_menu(restaurant_id)
        fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
        fb_trace.status = f"FALLBACK_AFTER_MCP_ERR ({err or 'unavailable'})"
        return menu, fb_trace

    async def create_base_cart(
        self,
        restaurant_id: str,
        items: List[Dict[str, Any]],
        pod_code: str,
    ) -> Tuple[Dict[str, Any], MCPTraceEntry]:
        req = {"restaurant_id": restaurant_id, "items": items, "pod_code": pod_code}
        live_res, latency, err = await self._call_live_tool("create_cart", req)
        if live_res and live_res.get("mcp_cart_ref"):
            trace = _make_trace(
                provider=self.provider_name,
                tool="swiggy_mcp.create_base_cart",
                status="OK_LIVE_MCP",
                latency_ms=latency,
                request=req,
                response_preview=live_res,
            )
            return live_res, trace

        cart, fb_trace = await self.fallback.create_base_cart(restaurant_id, items, pod_code)
        fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
        fb_trace.status = f"FALLBACK_AFTER_MCP_ERR ({err or 'unavailable'})"
        return cart, fb_trace

    async def get_order_tracking(self, mcp_order_ref: str) -> Tuple[Dict[str, Any], MCPTraceEntry]:
        live_res, latency, err = await self._call_live_tool("track_order", {"mcp_order_ref": mcp_order_ref})
        if live_res:
            trace = _make_trace(
                provider=self.provider_name,
                tool="swiggy_mcp.get_order_tracking",
                status="OK_LIVE_MCP",
                latency_ms=latency,
                request={"mcp_order_ref": mcp_order_ref},
                response_preview=live_res,
            )
            return live_res, trace

        track, fb_trace = await self.fallback.get_order_tracking(mcp_order_ref)
        fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
        fb_trace.status = f"FALLBACK_AFTER_MCP_ERR ({err or 'unavailable'})"
        return track, fb_trace


def get_commerce_provider() -> CommerceProvider:
    settings = get_settings()
    if settings.USE_LIVE_MCP:
        return LiveSwiggyMCPProvider(
            mcp_url=settings.SWIGGY_MCP_URL,
            mcp_token=settings.SWIGGY_MCP_TOKEN,
        )
    return VadodaraSeedProvider()
