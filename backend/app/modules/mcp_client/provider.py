import hashlib
import json
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional, Protocol, Tuple

from app.core.cache import cache_service
from app.core.config import get_settings
from app.modules.mcp_client.catalog import VADODARA_RESTAURANTS
from app.modules.mcp_client.swiggy_mcp import (
    MCPToolSpec,
    SwiggyFoodMCPClient,
    _format_exception,
    _is_auth_error,
    _pick_parul_address,
    get_swiggy_mcp_client,
)
from app.schemas.common import MCPTraceEntry

MCP_SEARCH_TTL_SECONDS = 900
MCP_MENU_TTL_SECONDS = 1800


def _query_sha256(query: str) -> str:
    normalized = " ".join(query.strip().lower().split())
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _make_trace(
    provider: str,
    tool: str,
    status: str,
    latency_ms: int,
    request: Dict[str, Any],
    response_preview: Dict[str, Any],
    cache: Optional[Literal["REDIS_HIT", "MEMORY_HIT", "MISS"]] = None,
) -> MCPTraceEntry:
    preview = dict(response_preview)
    if cache is not None:
        preview["cache"] = cache
    return MCPTraceEntry(
        layer="SWIGGY_MCP",
        provider=provider,
        tool=tool,
        status=status,
        latency_ms=latency_ms,
        cache=cache,
        request=request,
        response_preview=preview,
        timestamp=_now_iso(),
    )


def _infer_dietary_tag(item_name: str, raw_item: Dict[str, Any]) -> str:
    lower = item_name.lower()
    if "jain" in lower:
        return "JAIN"
    if any(k in lower for k in ("momo", "thukpa", "himalayan")):
        return "NORTH_EAST"
    if "halal" in lower:
        return "HALAL"
    is_veg = raw_item.get("isVeg")
    if is_veg is None:
        veg_cls = str(raw_item.get("itemAttribute", {}).get("vegClassifier", "")).upper()
        if veg_cls == "VEG":
            is_veg = True
        elif veg_cls == "NONVEG":
            is_veg = False
    if is_veg is True:
        return "PURE_VEG"
    if is_veg is False:
        return "NON_VEG"
    if any(k in lower for k in ("chicken", "mutton", "egg", "pork", "fish", "keema")):
        return "NON_VEG"
    return "PURE_VEG"


def _parse_price_inr(raw_item: Dict[str, Any]) -> int:
    for key in ("unit_price_inr", "price_inr", "finalPrice", "defaultPrice", "price"):
        raw_val = raw_item.get(key)
        val: Optional[float] = None
        if isinstance(raw_val, (int, float)):
            val = float(raw_val)
        elif isinstance(raw_val, str):
            cleaned = re.sub(r"[^\d.]", "", raw_val)
            if cleaned:
                try:
                    val = float(cleaned)
                except ValueError:
                    val = None
        if val is not None and val > 0:
            # Swiggy internal prices are often in paise (e.g. 14900 -> 149)
            if key in ("price", "defaultPrice", "finalPrice") and val >= 2000:
                return max(20, int(round(val / 100)))
            return max(10, int(round(val)))
    return 159


def _build_args_from_schema(
    spec: Optional[MCPToolSpec],
    desired: Dict[str, Any],
) -> Dict[str, Any]:
    """Map semantic discovery fields to whatever argument names Swiggy MCP tool schema expects."""
    if not spec or not spec.input_schema:
        return {k: v for k, v in desired.items() if v is not None and v != ""}

    props = spec.input_schema.get("properties")
    if not isinstance(props, dict) or not props:
        return {k: v for k, v in desired.items() if v is not None and v != ""}

    mapped: Dict[str, Any] = {}
    alias_groups = {
        "query": ("query", "search_query", "keyword", "searchText", "q", "term"),
        "address_id": ("addressId", "address_id", "selectedAddressId"),
        "restaurant_id": ("restaurantId", "restaurant_id", "id", "resId"),
        "area": ("area", "location", "city", "address"),
        "page": ("page",),
        "page_size": ("pageSize", "page_size"),
        "veg_filter": ("vegFilter", "veg_filter"),
    }
    for desired_key, aliases in alias_groups.items():
        val = desired.get(desired_key)
        if val is None or val == "":
            continue
        for prop_name in aliases:
            if prop_name in props:
                mapped[prop_name] = val
                break
    return mapped


def _extract_restaurants_list(payload: Any) -> List[Dict[str, Any]]:
    if isinstance(payload, list):
        return [r for r in payload if isinstance(r, dict)]
    if not isinstance(payload, dict):
        return []
    for key in ("restaurants", "results", "items", "list", "data"):
        val = payload.get(key)
        if isinstance(val, list):
            return [r for r in val if isinstance(r, dict)]
        if isinstance(val, dict):
            nested = _extract_restaurants_list(val)
            if nested:
                return nested
    return []


def _is_in_stock(raw_item: Dict[str, Any]) -> bool:
    in_stock = raw_item.get("inStock")
    if in_stock is None:
        return True
    if isinstance(in_stock, bool):
        return in_stock
    if isinstance(in_stock, (int, float)):
        return in_stock > 0
    return str(in_stock).strip().lower() not in ("0", "false", "no")


def _extract_menu_list(payload: Any, include_out_of_stock: bool = False) -> List[Dict[str, Any]]:
    def _keep(it: Dict[str, Any]) -> bool:
        return True if include_out_of_stock else _is_in_stock(it)

    if isinstance(payload, list):
        return [m for m in payload if isinstance(m, dict) and _keep(m)]
    if not isinstance(payload, dict):
        return []

    # Check both top-level and payload["data"] for Swiggy categories / items
    roots: List[Dict[str, Any]] = [payload]
    if isinstance(payload.get("data"), dict):
        roots.append(payload["data"])

    collected: List[Dict[str, Any]] = []
    for root in roots:
        categories = root.get("categories")
        if isinstance(categories, list):
            for cat in categories:
                if not isinstance(cat, dict):
                    continue
                cat_title = str(cat.get("title") or cat.get("categoryName") or cat.get("name") or "").strip()
                if isinstance(cat.get("items"), list):
                    for it in cat["items"]:
                        if isinstance(it, dict) and _keep(it):
                            enriched = dict(it)
                            if cat_title and not enriched.get("category") and not enriched.get("categoryName"):
                                enriched["category"] = cat_title
                            collected.append(enriched)
                if isinstance(cat.get("subcategories"), list):
                    for sub in cat["subcategories"]:
                        if not isinstance(sub, dict):
                            continue
                        sub_title = str(sub.get("title") or sub.get("name") or cat_title).strip()
                        if isinstance(sub.get("items"), list):
                            for it in sub["items"]:
                                if isinstance(it, dict) and _keep(it):
                                    enriched = dict(it)
                                    if sub_title and not enriched.get("category") and not enriched.get("categoryName"):
                                        enriched["category"] = sub_title
                                    collected.append(enriched)
    if collected:
        return collected

    for key in ("menu", "items", "dishes", "menuItems", "results", "data"):
        val = payload.get(key)
        if isinstance(val, list):
            return [m for m in val if isinstance(m, dict) and _keep(m)]
        if isinstance(val, dict):
            nested = _extract_menu_list(val, include_out_of_stock=include_out_of_stock)
            if nested:
                return nested
    return []


class CommerceProvider(Protocol):
    """Protocol strictly isolating Swiggy Food MCP primitives from Rasadhara orchestration."""

    async def discover_restaurants(
        self,
        area: str = "Parul University, Waghodia",
        dietary_tags: Optional[List[str]] = None,
        max_budget_inr: Optional[int] = None,
        cuisine_keywords: Optional[List[str]] = None,
        search_query: Optional[str] = None,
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
        search_query: Optional[str] = None,
    ) -> Tuple[List[Dict[str, Any]], MCPTraceEntry]:
        t0 = time.perf_counter()
        cleaned_query = " ".join((search_query or "").strip().lower().split())
        req = {
            "delivery_area": area,
            "search_query": cleaned_query,
            "dietary_tags": dietary_tags or [],
            "max_budget_inr": max_budget_inr,
            "cuisine_keywords": cuisine_keywords or [],
        }
        results: List[Dict[str, Any]] = []
        tags_set = {t.upper() for t in (dietary_tags or [])}
        kw_list = [k.lower() for k in (cuisine_keywords or []) if k]
        query_terms = [t for t in re.split(r"[^a-z0-9]+", cleaned_query) if len(t) >= 2] if cleaned_query else []

        for rest in VADODARA_RESTAURANTS:
            if tags_set:
                rest_tags = {t.upper() for t in rest["dietary_tags"]}
                menu_tags = {m["dietary_tag"].upper() for m in rest["menu"]}
                if not (tags_set & (rest_tags | menu_tags)):
                    continue
            if max_budget_inr is not None:
                if not any(m["unit_price_inr"] <= max_budget_inr for m in rest["menu"]):
                    continue
            if cleaned_query or kw_list:
                matched_menu = False
                for m in rest["menu"]:
                    item_blob = " ".join(
                        [
                            m["item_name"],
                            " ".join(m.get("keywords", [])),
                        ]
                    ).lower()
                    if cleaned_query and (cleaned_query in item_blob or cleaned_query in rest["restaurant_name"].lower()):
                        matched_menu = True
                        break
                    if query_terms and all(
                        (tok in item_blob or (tok.endswith("s") and len(tok) > 3 and tok[:-1] in item_blob))
                        for tok in query_terms
                    ):
                        matched_menu = True
                        break
                    if kw_list and any(
                        (kw in item_blob or (kw.endswith("s") and len(kw) > 3 and kw[:-1] in item_blob))
                        for kw in kw_list
                    ):
                        matched_menu = True
                        break
                if not matched_menu:
                    continue
            rest_copy = dict(rest)
            rest_copy["is_live_mcp"] = False
            results.append(rest_copy)

        if not results and not cleaned_query and not kw_list:
            results = [{**r, "is_live_mcp": False} for r in VADODARA_RESTAURANTS]

        latency = max(8, int((time.perf_counter() - t0) * 1000) + 12)
        trace = _make_trace(
            provider=self.provider_name,
            tool="swiggy_mcp.discover_restaurants",
            status="OK_SEED_CATALOG" if results else "OK_SEED_CATALOG_NO_MATCH",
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
        if match:
            enriched = dict(match)
            enriched["is_live_mcp"] = False
            enriched["categories"] = [
                {
                    "title": "Campus Pooled Menu",
                    "items": [{**it, "in_stock": True} for it in match["menu"]],
                }
            ]
            match = enriched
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
            "safety_guardrail": "place_food_order / confirm_order strictly disabled; simulated via RASADHARA_ENGINE.",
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
    """Calls Swiggy Food MCP via Streamable HTTP + OAuth 2.1 PKCE and falls back safely to VadodaraSeedProvider."""

    provider_name = "LiveSwiggyMCPProvider"

    def __init__(
        self,
        mcp_url: str,
        mcp_token: str = "",
        fallback: Optional[VadodaraSeedProvider] = None,
        mcp_client: Optional[SwiggyFoodMCPClient] = None,
    ) -> None:
        self.mcp_url = mcp_url
        self.mcp_token = mcp_token
        self.fallback = fallback or VadodaraSeedProvider()
        self.mcp_client = mcp_client or get_swiggy_mcp_client()
        self._live_cache: Dict[str, Dict[str, Any]] = {}

    def _has_auth(self) -> bool:
        return bool(self.mcp_token) or self.mcp_client.has_tokens()

    def _normalize_restaurant(self, raw: Dict[str, Any], idx: int) -> Dict[str, Any]:
        info = raw.get("info", raw) if isinstance(raw.get("info"), dict) else raw
        rid = str(
            info.get("restaurant_id")
            or info.get("id")
            or info.get("restaurantId")
            or f"swiggy-live-{idx}"
        )
        name = str(
            info.get("restaurant_name")
            or info.get("name")
            or f"Swiggy Partner #{idx + 1}"
        )
        area = str(
            info.get("restaurant_area")
            or info.get("areaName")
            or info.get("locality")
            or info.get("area")
            or "Vadodara"
        )
        sla = info.get("sla") if isinstance(info.get("sla"), dict) else {}
        dist_raw = info.get("distance_km") or info.get("distanceKm") or sla.get("lastMileTravel") or 12.0
        try:
            distance_km = float(dist_raw)
        except Exception:
            distance_km = 12.0
        rating_raw = info.get("avgRating") or info.get("rating") or 4.3
        try:
            rating = float(rating_raw)
        except Exception:
            rating = 4.3
        cuisines = info.get("cuisine_tags") or info.get("cuisines") or ["Indian"]
        if not isinstance(cuisines, list):
            cuisines = [str(cuisines)]
        raw_menu = _extract_menu_list(raw)
        norm_menu = [self._normalize_menu_item(m, j) for j, m in enumerate(raw_menu)]
        dietary_tags = sorted({m["dietary_tag"] for m in norm_menu}) if norm_menu else ["PURE_VEG", "NON_VEG"]
        return {
            "restaurant_id": rid,
            "restaurant_name": name,
            "restaurant_area": area,
            "distance_km": round(distance_km, 1),
            "rating": rating,
            "prep_mins": int(sla.get("deliveryTime") or info.get("deliveryTimeMinutes") or info.get("deliveryTime") or info.get("prep_mins") or 25),
            "cuisine_tags": [str(c) for c in cuisines[:6]],
            "dietary_tags": dietary_tags,
            "availability_status": str(info.get("availabilityStatus") or "OPEN"),
            "is_live_mcp": True,
            "menu": norm_menu,
        }

    def _normalize_menu_item(self, raw: Dict[str, Any], idx: int, from_search_menu: bool = False) -> Dict[str, Any]:
        info = raw.get("card", {}).get("info", raw) if isinstance(raw.get("card"), dict) else raw
        name = str(info.get("item_name") or info.get("name") or f"Dish #{idx + 1}")
        item_id = str(
            info.get("mcp_item_id")
            or info.get("menu_item_id")
            or info.get("id")
            or f"SWG-ITEM-{idx + 1}"
        )
        price = _parse_price_inr(info)
        tag = _infer_dietary_tag(name, info)
        desc = str(info.get("description") or "").strip()
        cat = str(info.get("category") or info.get("categoryName") or "").strip()
        image_url = info.get("imageUrl") or info.get("image_url")
        if not image_url and info.get("imageId"):
            image_url = f"https://media-assets.swiggy.com/swiggy/image/upload/fl_lossy,f_auto,q_auto,w_300/{info['imageId']}"
        variant_parts: List[str] = []
        variants_v2 = info.get("variantsV2")
        if isinstance(variants_v2, dict) and isinstance(variants_v2.get("variantGroups"), list):
            for vg in variants_v2["variantGroups"][:2]:
                if isinstance(vg, dict) and vg.get("name"):
                    variant_parts.append(str(vg["name"]))
        addons = info.get("addons")
        if isinstance(addons, list) and addons:
            variant_parts.append(f"{len(addons)} add-on groups")
        variant_summary = " • ".join(variant_parts) if variant_parts else None
        keywords = [w for w in re.split(r"[^a-z0-9]+", f"{name} {cat} {desc}".lower()) if len(w) >= 2]
        return {
            "mcp_item_id": item_id,
            "item_name": name,
            "unit_price_inr": price,
            "dietary_tag": tag,
            "category": cat or None,
            "description": desc or None,
            "image_url": str(image_url) if image_url else None,
            "variant_summary": variant_summary,
            "in_stock": _is_in_stock(info),
            "from_search_menu": from_search_menu,
            "is_live_mcp": True,
            "protein_g": info.get("protein_g"),
            "calories": info.get("calories"),
            "keywords": list(dict.fromkeys(keywords))[:14],
        }

    def _pick_seed_fallback_for_restaurant(self, restaurant_id: str) -> Dict[str, Any]:
        cached = self._live_cache.get(restaurant_id, {})
        cuisines_blob = " ".join(cached.get("cuisine_tags", [])).lower()
        name_blob = str(cached.get("restaurant_name", "")).lower()
        haystack = f"{name_blob} {cuisines_blob}"
        for rest in VADODARA_RESTAURANTS:
            if any(k.lower() in haystack for k in rest["cuisine_tags"]):
                return rest
        return VADODARA_RESTAURANTS[0]

    def _build_live_query(
        self,
        cuisine_keywords: Optional[List[str]],
        dietary_tags: Optional[List[str]],
        raw_prompt: str = "",
        search_query: str = "",
    ) -> str:
        clean_search = " ".join((search_query or "").strip().split())
        if clean_search:
            return clean_search
        clean_kws = [k.strip() for k in (cuisine_keywords or []) if k and k.strip()]
        if clean_kws:
            return " ".join(clean_kws[:4])
        if raw_prompt:
            tokens = [
                w
                for w in re.split(r"[^a-zA-Z0-9]+", raw_prompt.lower())
                if len(w) >= 2 and w not in {"find", "under", "for", "with", "and", "the", "roommates", "friends", "students"}
            ]
            if tokens:
                return " ".join(tokens[:5])
        if dietary_tags:
            return " ".join(t.replace("_", " ").lower() for t in dietary_tags[:2])
        return "biryani protein bowl"

    async def discover_with_menus(
        self,
        area: str = "Parul University, Waghodia",
        dietary_tags: Optional[List[str]] = None,
        max_budget_inr: Optional[int] = None,
        cuisine_keywords: Optional[List[str]] = None,
        raw_prompt: str = "",
        search_query: str = "",
    ) -> Tuple[List[Dict[str, Any]], List[MCPTraceEntry]]:
        """Execute search_menu, search_restaurants, and top-2 get_restaurant_menu with Redis cache-aside."""
        traces: List[MCPTraceEntry] = []
        if not self._has_auth():
            results, fb_trace = await self.fallback.discover_restaurants(
                area, dietary_tags, max_budget_inr, cuisine_keywords, search_query=search_query
            )
            fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
            fb_trace.status = "FALLBACK_AFTER_MCP_ERR (401 unauthenticated — connect Swiggy MCP)"
            return results, [fb_trace]

        query_text = self._build_live_query(cuisine_keywords, dietary_tags, raw_prompt, search_query)
        veg_only = 1 if (dietary_tags and set(dietary_tags).issubset({"PURE_VEG", "JAIN"})) else 0
        q_hash = _query_sha256(query_text)

        # Ensure addressId is checked via Redis cache first
        await self.mcp_client.ensure_address_loaded()
        active_address = self.mcp_client._active_address
        address_id = self.mcp_client._active_address_id
        restaurants_by_id: Dict[str, Dict[str, Any]] = {}

        def _ingest_search_menu(sm_items: List[Dict[str, Any]]) -> List[str]:
            sample_dishes: List[str] = []
            for idx, raw_item in enumerate(sm_items[:25]):
                rname = str(raw_item.get("restaurant_name") or raw_item.get("restaurantName") or "Swiggy Live Partner")
                rid = str(
                    raw_item.get("restaurant_id")
                    or raw_item.get("restaurantId")
                    or f"swiggy-live-{hashlib.sha256(rname.encode('utf-8')).hexdigest()[:8]}"
                )
                norm_item = self._normalize_menu_item(raw_item, idx, from_search_menu=True)
                if len(sample_dishes) < 3:
                    sample_dishes.append(f"{norm_item['item_name']} (₹{norm_item['unit_price_inr']})")
                if rid not in restaurants_by_id:
                    rest_entry = self._normalize_restaurant(
                        {
                            "id": rid,
                            "name": rname,
                            "areaName": raw_item.get("restaurant_area") or raw_item.get("areaName") or "Parul University",
                            "distanceKm": raw_item.get("distanceKm") or 5.0,
                            "deliveryTimeMinutes": raw_item.get("deliveryTimeMinutes") or 30,
                            "avgRating": raw_item.get("restaurant_rating") or 4.2,
                            "cuisines": [query_text.title()],
                            "availabilityStatus": "OPEN",
                        },
                        len(restaurants_by_id),
                    )
                    restaurants_by_id[rid] = rest_entry
                    self._live_cache[rid] = rest_entry
                existing_ids = {m["mcp_item_id"] for m in restaurants_by_id[rid]["menu"]}
                if norm_item["mcp_item_id"] not in existing_ids:
                    restaurants_by_id[rid]["menu"].append(norm_item)
                    restaurants_by_id[rid]["dietary_tags"] = sorted(
                        {m["dietary_tag"] for m in restaurants_by_id[rid]["menu"]}
                    )
            return sample_dishes

        def _ingest_search_restaurants(selected_raw_rests: List[Dict[str, Any]]) -> List[str]:
            sr_ids: List[str] = []
            for i, raw in enumerate(selected_raw_rests[:6]):
                norm = self._normalize_restaurant(raw, i)
                rid = norm["restaurant_id"]
                sr_ids.append(rid)
                if rid in restaurants_by_id:
                    existing_menu = restaurants_by_id[rid]["menu"]
                    norm["menu"] = existing_menu
                    if existing_menu:
                        norm["dietary_tags"] = sorted({m["dietary_tag"] for m in existing_menu})
                restaurants_by_id[rid] = norm
                self._live_cache[rid] = norm
            return sr_ids

        sm_cache_key = f"rasadhara:v1:mcp:search_menu:{address_id or 'default'}:{veg_only}:{q_hash}"
        sr_cache_key = f"rasadhara:v1:mcp:search_restaurants:{address_id or 'default'}:{q_hash}"

        t_sm = time.perf_counter()
        cached_sm, sm_source = (
            await cache_service.get_json_with_source(sm_cache_key)
            if address_id
            else (None, "MISS")
        )
        t_sr = time.perf_counter()
        cached_sr, sr_source = (
            await cache_service.get_json_with_source(sr_cache_key)
            if address_id
            else (None, "MISS")
        )

        sm_args: Dict[str, Any] = {"query": query_text, "addressId": address_id}
        if veg_only == 1:
            sm_args["vegFilter"] = 1
        sr_args = {"addressId": address_id, "query": query_text}

        sr_rest_ids: List[str] = []
        sm_rest_items_ready = False
        if isinstance(cached_sm, dict) and cached_sm.get("items"):
            sm_items = cached_sm["items"]
            sample_dishes = _ingest_search_menu(sm_items)
            sm_rest_items_ready = bool([r for r in restaurants_by_id.values() if r.get("menu")])
            traces.append(
                _make_trace(
                    provider=self.provider_name,
                    tool="search_menu",
                    status="OK_LIVE_MCP",
                    latency_ms=max(1, int((time.perf_counter() - t_sm) * 1000)),
                    cache=sm_source,
                    request=sm_args,
                    response_preview={
                        "source": "SWIGGY_MCP",
                        "item_count": len(sm_items),
                        "sample_dishes": sample_dishes,
                    },
                )
            )

        if sm_rest_items_ready:
            return [r for r in restaurants_by_id.values() if r.get("menu")], traces
        if isinstance(cached_sr, dict) and cached_sr.get("restaurants"):
            selected_raw_rests = cached_sr["restaurants"]
            sr_rest_ids = _ingest_search_restaurants(selected_raw_rests)
            traces.append(
                _make_trace(
                    provider=self.provider_name,
                    tool="search_restaurants",
                    status="OK_LIVE_MCP",
                    latency_ms=max(1, int((time.perf_counter() - t_sr) * 1000)),
                    cache=sr_source,
                    request=sr_args,
                    response_preview={
                        "source": "SWIGGY_MCP",
                        "matched_count": len(selected_raw_rests),
                        "open_count": cached_sr.get("open_count", len(selected_raw_rests)),
                        "restaurants": [restaurants_by_id[rid]["restaurant_name"] for rid in sr_rest_ids],
                        "active_address": active_address,
                    },
                )
            )

        # Check cached per-restaurant menus if search_restaurants was already a hit
        pending_menu_rids: List[str] = []
        if sr_rest_ids:
            for rid in sr_rest_ids[:2]:
                gm_cache_key = f"rasadhara:v1:mcp:menu:{address_id}:{rid}"
                t_gm = time.perf_counter()
                cached_gm, gm_source = await cache_service.get_json_with_source(gm_cache_key)
                if isinstance(cached_gm, dict) and cached_gm.get("items"):
                    raw_items = cached_gm["items"]
                    norm_items = [self._normalize_menu_item(m, j) for j, m in enumerate(raw_items[:12])]
                    rest = restaurants_by_id[rid]
                    existing_ids = {m["mcp_item_id"] for m in rest["menu"]}
                    for it in norm_items:
                        if it["mcp_item_id"] not in existing_ids:
                            rest["menu"].append(it)
                            existing_ids.add(it["mcp_item_id"])
                    rest["dietary_tags"] = sorted({m["dietary_tag"] for m in rest["menu"]})
                    traces.append(
                        _make_trace(
                            provider=self.provider_name,
                            tool="get_restaurant_menu",
                            status="OK_LIVE_MCP",
                            latency_ms=max(1, int((time.perf_counter() - t_gm) * 1000)),
                            cache=gm_source,
                            request={"addressId": address_id, "restaurantId": str(rid)},
                            response_preview={
                                "source": "SWIGGY_MCP",
                                "restaurant_id": rid,
                                "restaurant_name": rest["restaurant_name"],
                                "item_count": len(norm_items),
                                "sample_dishes": [
                                    f"{it['item_name']} (₹{it['unit_price_inr']})" for it in norm_items[:3]
                                ],
                            },
                        )
                    )
                else:
                    pending_menu_rids.append(rid)

        need_live_session = (
            not address_id
            or sm_source == "MISS"
            or sr_source == "MISS"
            or bool(pending_menu_rids)
        )

        if not need_live_session:
            populated = [r for r in restaurants_by_id.values() if r.get("menu")]
            if populated:
                return populated, traces

        cooldown_rem = self.mcp_client.cooldown_seconds_remaining()
        if cooldown_rem > 0:
            traces.append(
                _make_trace(
                    provider=f"{self.provider_name} -> {self.fallback.provider_name}",
                    tool="swiggy_mcp.session",
                    status=f"FALLBACK_AFTER_MCP_ERR (gateway_cooldown {cooldown_rem}s remaining)",
                    latency_ms=0,
                    request={"query": query_text},
                    response_preview={"cooldown_seconds_remaining": cooldown_rem},
                )
            )
            fb_results, fb_trace = await self.fallback.discover_restaurants(
                area, dietary_tags, max_budget_inr, cuisine_keywords, search_query=search_query
            )
            fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
            fb_trace.status = "OK_SEED_FALLBACK_WITH_ITEMS" if fb_results else "OK_SEED_FALLBACK_NO_MATCH"
            return fb_results, traces + [fb_trace]

        try:
            async with self.mcp_client.open_session() as session:
                # 1. get_addresses once per session/cache to resolve addressId
                if not self.mcp_client._active_address_id:
                    addr_payload, addr_lat, addr_err, addr_snip = await self.mcp_client.call_tool_on_session(
                        session, "get_addresses", {}
                    )
                    if addr_payload and not addr_err:
                        label, addr_id = _pick_parul_address(addr_payload)
                        if label:
                            self.mcp_client._active_address = label
                        if addr_id:
                            self.mcp_client._active_address_id = addr_id
                        self.mcp_client._save_cached_metadata()
                        await cache_service.set_json(
                            "rasadhara:v1:mcp:addresses",
                            {"active_address": self.mcp_client._active_address, "active_address_id": self.mcp_client._active_address_id},
                            MCP_MENU_TTL_SECONDS,
                        )
                        traces.append(
                            _make_trace(
                                provider=self.provider_name,
                                tool="get_addresses",
                                status="OK_LIVE_MCP",
                                latency_ms=addr_lat,
                                cache="MISS",
                                request={},
                                response_preview={
                                    "source": "SWIGGY_MCP",
                                    "active_address": self.mcp_client._active_address,
                                    "addressId": self.mcp_client._active_address_id,
                                },
                            )
                        )
                    elif addr_err:
                        traces.append(
                            _make_trace(
                                provider=self.provider_name,
                                tool="get_addresses",
                                status=f"FALLBACK_AFTER_MCP_ERR ({addr_err})",
                                latency_ms=addr_lat,
                                cache="MISS",
                                request={},
                                response_preview={"snippet": addr_snip[:200]},
                            )
                        )

                active_address = self.mcp_client._active_address
                address_id = self.mcp_client._active_address_id
                sm_args["addressId"] = address_id
                sr_args["addressId"] = address_id
                sm_cache_key = f"rasadhara:v1:mcp:search_menu:{address_id or 'default'}:{veg_only}:{q_hash}"
                sr_cache_key = f"rasadhara:v1:mcp:search_restaurants:{address_id or 'default'}:{q_hash}"

                # 2. search_menu primary discovery (when cache MISS)
                sm_err: Optional[str] = None
                if sm_source == "MISS":
                    sm_payload, sm_lat, sm_err, sm_snip = await self.mcp_client.call_tool_on_session(
                        session, "search_menu", sm_args
                    )
                    sm_items = _extract_menu_list(sm_payload) if (sm_payload and not sm_err) else []
                    if sm_items:
                        sample_dishes = _ingest_search_menu(sm_items)
                        await cache_service.set_json(sm_cache_key, {"items": sm_items}, MCP_SEARCH_TTL_SECONDS)
                        traces.append(
                            _make_trace(
                                provider=self.provider_name,
                                tool="search_menu",
                                status="OK_LIVE_MCP",
                                latency_ms=sm_lat,
                                cache="MISS",
                                request=sm_args,
                                response_preview={
                                    "source": "SWIGGY_MCP",
                                    "item_count": len(sm_items),
                                    "sample_dishes": sample_dishes,
                                },
                            )
                        )
                        populated_sm = [r for r in restaurants_by_id.values() if r.get("menu")]
                        if populated_sm:
                            return populated_sm, traces
                    elif sm_err:
                        traces.append(
                            _make_trace(
                                provider=f"{self.provider_name} -> {self.fallback.provider_name}",
                                tool="search_menu",
                                status=f"FALLBACK_AFTER_MCP_ERR ({sm_err})",
                                latency_ms=sm_lat,
                                cache="MISS",
                                request=sm_args,
                                response_preview={"snippet": sm_snip[:200]},
                            )
                        )

                # 3. search_restaurants fallback ONLY if search_menu returned 0 items without auth/rate-limit error
                if sr_source == "MISS" and not sm_err:
                    sr_payload, sr_lat, sr_err, sr_snip = await self.mcp_client.call_tool_on_session(
                        session, "search_restaurants", sr_args
                    )
                    raw_rests = _extract_restaurants_list(sr_payload) if (sr_payload and not sr_err) else []
                    open_raw_rests = [
                        r for r in raw_rests
                        if not r.get("availabilityStatus") or str(r.get("availabilityStatus")).upper() == "OPEN"
                    ]
                    selected_raw_rests = open_raw_rests or raw_rests
                    sr_rest_ids = _ingest_search_restaurants(selected_raw_rests)
                    if sr_payload and not sr_err and selected_raw_rests:
                        await cache_service.set_json(
                            sr_cache_key,
                            {"restaurants": selected_raw_rests, "open_count": len(open_raw_rests)},
                            MCP_SEARCH_TTL_SECONDS,
                        )
                        traces.append(
                            _make_trace(
                                provider=self.provider_name,
                                tool="search_restaurants",
                                status="OK_LIVE_MCP",
                                latency_ms=sr_lat,
                                cache="MISS",
                                request=sr_args,
                                response_preview={
                                    "source": "SWIGGY_MCP",
                                    "matched_count": len(selected_raw_rests),
                                    "open_count": len(open_raw_rests),
                                    "restaurants": [restaurants_by_id[rid]["restaurant_name"] for rid in sr_rest_ids],
                                    "active_address": active_address,
                                },
                            )
                        )
                    else:
                        traces.append(
                            _make_trace(
                                provider=f"{self.provider_name} -> {self.fallback.provider_name}",
                                tool="search_restaurants",
                                status=f"FALLBACK_AFTER_MCP_ERR ({sr_err or 'no live restaurants returned'})",
                                latency_ms=sr_lat,
                                cache="MISS",
                                request=sr_args,
                                response_preview={"snippet": sr_snip[:200]},
                            )
                        )
                    pending_menu_rids = sr_rest_ids[:2]

                # 4. get_restaurant_menu sequentially ONLY when search_menu didn't error and didn't populate items
                target_rids = (pending_menu_rids or list(restaurants_by_id.keys())[:2]) if not sm_err else []
                for rid in target_rids[:2]:
                    rest = restaurants_by_id.get(rid)
                    if rest is None:
                        continue
                    gm_cache_key = f"rasadhara:v1:mcp:menu:{address_id}:{rid}"
                    t_gm_cached = time.perf_counter()
                    cached_gm, gm_source = await cache_service.get_json_with_source(gm_cache_key)
                    if isinstance(cached_gm, dict) and cached_gm.get("items"):
                        raw_items = cached_gm["items"]
                        norm_items = [self._normalize_menu_item(m, j) for j, m in enumerate(raw_items[:12])]
                        existing_ids = {m["mcp_item_id"] for m in rest["menu"]}
                        for it in norm_items:
                            if it["mcp_item_id"] not in existing_ids:
                                rest["menu"].append(it)
                                existing_ids.add(it["mcp_item_id"])
                        rest["dietary_tags"] = sorted({m["dietary_tag"] for m in rest["menu"]})
                        traces.append(
                            _make_trace(
                                provider=self.provider_name,
                                tool="get_restaurant_menu",
                                status="OK_LIVE_MCP",
                                latency_ms=max(1, int((time.perf_counter() - t_gm_cached) * 1000)),
                                cache=gm_source,
                                request={"addressId": address_id, "restaurantId": str(rid)},
                                response_preview={
                                    "source": "SWIGGY_MCP",
                                    "restaurant_id": rid,
                                    "restaurant_name": rest["restaurant_name"],
                                    "item_count": len(norm_items),
                                    "sample_dishes": [f"{it['item_name']} (₹{it['unit_price_inr']})" for it in norm_items[:3]],
                                },
                            )
                        )
                        continue

                    gm_args = {"addressId": address_id, "restaurantId": str(rid)}
                    gm_payload, gm_lat, gm_err, gm_snip = await self.mcp_client.call_tool_on_session(
                        session, "get_restaurant_menu", gm_args
                    )
                    raw_items = _extract_menu_list(gm_payload) if (gm_payload and not gm_err) else []
                    if raw_items:
                        await cache_service.set_json(gm_cache_key, {"items": raw_items}, MCP_MENU_TTL_SECONDS)
                        norm_items = [self._normalize_menu_item(m, j) for j, m in enumerate(raw_items[:12])]
                        existing_ids = {m["mcp_item_id"] for m in rest["menu"]}
                        for it in norm_items:
                            if it["mcp_item_id"] not in existing_ids:
                                rest["menu"].append(it)
                                existing_ids.add(it["mcp_item_id"])
                        rest["dietary_tags"] = sorted({m["dietary_tag"] for m in rest["menu"]})
                        traces.append(
                            _make_trace(
                                provider=self.provider_name,
                                tool="get_restaurant_menu",
                                status="OK_LIVE_MCP",
                                latency_ms=gm_lat,
                                cache="MISS",
                                request=gm_args,
                                response_preview={
                                    "source": "SWIGGY_MCP",
                                    "restaurant_id": rid,
                                    "restaurant_name": rest["restaurant_name"],
                                    "item_count": len(norm_items),
                                    "sample_dishes": [f"{it['item_name']} (₹{it['unit_price_inr']})" for it in norm_items[:3]],
                                },
                            )
                        )
                    elif gm_err:
                        traces.append(
                            _make_trace(
                                provider=f"{self.provider_name} -> {self.fallback.provider_name}",
                                tool="get_restaurant_menu",
                                status=f"FALLBACK_AFTER_MCP_ERR ({gm_err})",
                                latency_ms=gm_lat,
                                cache="MISS",
                                request=gm_args,
                                response_preview={"restaurant_id": rid, "snippet": gm_snip[:200]},
                            )
                        )

                populated = [r for r in restaurants_by_id.values() if r.get("menu")]
                if populated:
                    return populated, traces
        except BaseException as exc:
            err_msg = _format_exception(exc)
            self.mcp_client.record_error(err_msg, exc)
            traces.append(
                _make_trace(
                    provider=f"{self.provider_name} -> {self.fallback.provider_name}",
                    tool="swiggy_mcp.session",
                    status=f"FALLBACK_AFTER_MCP_ERR ({err_msg})",
                    latency_ms=0,
                    request={"query": query_text},
                    response_preview={
                        "cooldown_seconds_remaining": self.mcp_client.cooldown_seconds_remaining()
                    },
                )
            )

        populated_after_err = [r for r in restaurants_by_id.values() if r.get("menu")]
        if populated_after_err:
            return populated_after_err, traces

        # Clean fallback to curated VadodaraSeedProvider matching intent
        fb_results, fb_trace = await self.fallback.discover_restaurants(
            area, dietary_tags, max_budget_inr, cuisine_keywords, search_query=search_query
        )
        fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
        if traces:
            fb_trace.status = "OK_SEED_FALLBACK_WITH_ITEMS" if fb_results else "OK_SEED_FALLBACK_NO_MATCH"
        return fb_results, traces + [fb_trace]

    async def discover_restaurants(
        self,
        area: str = "Parul University, Waghodia",
        dietary_tags: Optional[List[str]] = None,
        max_budget_inr: Optional[int] = None,
        cuisine_keywords: Optional[List[str]] = None,
        search_query: Optional[str] = None,
    ) -> Tuple[List[Dict[str, Any]], MCPTraceEntry]:
        req = {
            "area": area,
            "search_query": search_query or "",
            "dietary_tags": dietary_tags or [],
            "max_budget_inr": max_budget_inr,
            "cuisine_keywords": cuisine_keywords or [],
        }

        if not self._has_auth():
            results, fb_trace = await self.fallback.discover_restaurants(
                area, dietary_tags, max_budget_inr, cuisine_keywords, search_query=search_query
            )
            fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
            fb_trace.status = "FALLBACK_AFTER_MCP_ERR (401 unauthenticated — connect Swiggy MCP)"
            return results, fb_trace

        active_address = await self.mcp_client.ensure_address_loaded()
        address_id = self.mcp_client._active_address_id
        query_text = self._build_live_query(cuisine_keywords, dietary_tags, "", search_query or "")
        sr_cache_key = f"rasadhara:v1:mcp:search_restaurants:{address_id or 'default'}:{_query_sha256(query_text)}"
        tool_args = {"addressId": address_id, "query": query_text}

        if address_id:
            t_sr = time.perf_counter()
            cached_sr, sr_source = await cache_service.get_json_with_source(sr_cache_key)
            if isinstance(cached_sr, dict) and cached_sr.get("restaurants"):
                normalized = [self._normalize_restaurant(r, i) for i, r in enumerate(cached_sr["restaurants"][:8])]
                for rest in normalized:
                    self._live_cache[rest["restaurant_id"]] = rest
                trace = _make_trace(
                    provider=self.provider_name,
                    tool="search_restaurants",
                    status="OK_LIVE_MCP",
                    latency_ms=max(1, int((time.perf_counter() - t_sr) * 1000)),
                    cache=sr_source,
                    request={"tool_args": tool_args, "active_address": active_address},
                    response_preview={
                        "source": "SWIGGY_MCP",
                        "matched_count": len(normalized),
                        "active_address": active_address,
                    },
                )
                return normalized, trace

        payload, latency, err, snippet = await self.mcp_client.call_tool("search_restaurants", tool_args)
        raw_restaurants = _extract_restaurants_list(payload)
        if payload and not err and raw_restaurants:
            await cache_service.set_json(sr_cache_key, {"restaurants": raw_restaurants}, MCP_SEARCH_TTL_SECONDS)
            normalized = [self._normalize_restaurant(r, i) for i, r in enumerate(raw_restaurants[:8])]
            for rest in normalized:
                self._live_cache[rest["restaurant_id"]] = rest
            trace = _make_trace(
                provider=self.provider_name,
                tool="search_restaurants",
                status="OK_LIVE_MCP",
                latency_ms=latency,
                cache="MISS",
                request={"tool_args": tool_args, "active_address": active_address},
                response_preview={
                    "source": "SWIGGY_MCP",
                    "matched_count": len(normalized),
                    "active_address": active_address,
                    "response_snippet": snippet[:280],
                },
            )
            return normalized, trace

        results, fb_trace = await self.fallback.discover_restaurants(
            area, dietary_tags, max_budget_inr, cuisine_keywords
        )
        fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
        fb_trace.status = f"FALLBACK_AFTER_MCP_ERR ({err or 'no live restaurants returned'})"
        return results, fb_trace

    async def get_menu(self, restaurant_id: str) -> Tuple[Optional[Dict[str, Any]], MCPTraceEntry]:
        if not self._has_auth():
            menu, fb_trace = await self.fallback.get_menu(restaurant_id)
            fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
            fb_trace.status = "FALLBACK_AFTER_MCP_ERR (401 unauthenticated — connect Swiggy MCP)"
            return menu, fb_trace

        await self.mcp_client.ensure_address_loaded()
        address_id = self.mcp_client._active_address_id
        tool_args = {
            "addressId": address_id,
            "restaurantId": str(restaurant_id),
        }
        gm_cache_key = f"rasadhara:v1:mcp:menu:{address_id or 'default'}:{restaurant_id}"

        def _group_categories(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
            grouped: Dict[str, List[Dict[str, Any]]] = {}
            for it in items:
                title = str(it.get("category") or "Recommended")
                grouped.setdefault(title, []).append(it)
            return [{"title": title, "items": cat_items} for title, cat_items in grouped.items()]

        if address_id and not restaurant_id.startswith("swiggy-vdr-"):
            t_gm = time.perf_counter()
            cached_gm, gm_source = await cache_service.get_json_with_source(gm_cache_key)
            if isinstance(cached_gm, dict) and cached_gm.get("items"):
                norm_items = [self._normalize_menu_item(m, i) for i, m in enumerate(cached_gm["items"][:40])]
                cached_rest = self._live_cache.get(restaurant_id, {})
                menu_obj = {
                    "restaurant_id": restaurant_id,
                    "restaurant_name": cached_rest.get("restaurant_name") or cached_gm.get("restaurant_name") or "Swiggy Live Partner",
                    "restaurant_area": cached_rest.get("restaurant_area") or cached_gm.get("restaurant_area") or "Vadodara",
                    "distance_km": cached_rest.get("distance_km", 12.0),
                    "rating": cached_rest.get("rating", 4.4),
                    "prep_mins": cached_rest.get("prep_mins", 24),
                    "cuisine_tags": cached_rest.get("cuisine_tags", ["Indian"]),
                    "dietary_tags": sorted({m["dietary_tag"] for m in norm_items}),
                    "is_live_mcp": True,
                    "categories": _group_categories(norm_items),
                    "menu": norm_items,
                }
                trace = _make_trace(
                    provider=self.provider_name,
                    tool="get_restaurant_menu",
                    status="OK_LIVE_MCP",
                    latency_ms=max(1, int((time.perf_counter() - t_gm) * 1000)),
                    cache=gm_source,
                    request=tool_args,
                    response_preview={
                        "source": "SWIGGY_MCP",
                        "restaurant_name": menu_obj["restaurant_name"],
                        "item_count": len(norm_items),
                        "sample_dishes": [f"{it['item_name']} (₹{it['unit_price_inr']})" for it in norm_items[:3]],
                    },
                )
                return menu_obj, trace

        payload, latency, err, snippet = await self.mcp_client.call_tool("get_restaurant_menu", tool_args)
        raw_items = _extract_menu_list(payload, include_out_of_stock=True)
        if payload and not err and raw_items:
            norm_items = [self._normalize_menu_item(m, i) for i, m in enumerate(raw_items[:40])]
            cached = self._live_cache.get(restaurant_id, {})
            rest_meta = payload.get("restaurant", {}) if isinstance(payload, dict) else {}
            if not isinstance(rest_meta, dict):
                rest_meta = {}
            menu_obj = {
                "restaurant_id": restaurant_id,
                "restaurant_name": cached.get("restaurant_name")
                or rest_meta.get("name")
                or (payload.get("restaurant_name") if isinstance(payload, dict) else None)
                or "Swiggy Live Partner",
                "restaurant_area": cached.get("restaurant_area") or rest_meta.get("areaName") or "Vadodara",
                "distance_km": cached.get("distance_km", 12.0),
                "rating": cached.get("rating", 4.4),
                "prep_mins": cached.get("prep_mins") or rest_meta.get("deliveryTime") or 24,
                "cuisine_tags": cached.get("cuisine_tags") or rest_meta.get("cuisines") or ["Indian"],
                "dietary_tags": sorted({m["dietary_tag"] for m in norm_items}),
                "is_live_mcp": True,
                "categories": _group_categories(norm_items),
                "menu": norm_items,
            }
            if address_id:
                await cache_service.set_json(
                    gm_cache_key,
                    {
                        "items": raw_items,
                        "restaurant_name": menu_obj["restaurant_name"],
                        "restaurant_area": menu_obj["restaurant_area"],
                    },
                    MCP_MENU_TTL_SECONDS,
                )
            trace = _make_trace(
                provider=self.provider_name,
                tool="get_restaurant_menu",
                status="OK_LIVE_MCP",
                latency_ms=latency,
                cache="MISS",
                request=tool_args,
                response_preview={
                    "source": "SWIGGY_MCP",
                    "restaurant_name": menu_obj["restaurant_name"],
                    "item_count": len(norm_items),
                    "sample_dishes": [f"{it['item_name']} (₹{it['unit_price_inr']})" for it in norm_items[:3]],
                    "response_snippet": snippet[:280],
                },
            )
            return menu_obj, trace

        menu, fb_trace = await self.fallback.get_menu(restaurant_id)
        if menu is None and not restaurant_id.startswith("swiggy-vdr-"):
            matched_rest = self._pick_seed_fallback_for_restaurant(restaurant_id)
            menu = matched_rest
            fb_trace = _make_trace(
                provider=f"{self.provider_name} -> {self.fallback.provider_name}",
                tool="swiggy_mcp.get_menu",
                status=f"FALLBACK_AFTER_MCP_ERR ({err or 'empty live menu'}; matched {matched_rest['restaurant_name']})",
                latency_ms=fb_trace.latency_ms,
                request={"restaurant_id": restaurant_id},
                response_preview={
                    "restaurant_name": matched_rest["restaurant_name"],
                    "item_count": len(matched_rest["menu"]),
                },
            )
            return menu, fb_trace

        fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
        fb_trace.status = f"FALLBACK_AFTER_MCP_ERR ({err or 'unavailable'})"
        return menu, fb_trace

    async def create_base_cart(
        self,
        restaurant_id: str,
        items: List[Dict[str, Any]],
        pod_code: str,
    ) -> Tuple[Dict[str, Any], MCPTraceEntry]:
        # Safety Guardrail: NEVER call place_food_order / confirm_order on live Swiggy MCP.
        # Keep cart/order placement simulated via RASADHARA_ENGINE + VadodaraSeedProvider.
        cart, fb_trace = await self.fallback.create_base_cart(restaurant_id, items, pod_code)
        if not self._has_auth():
            fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
            fb_trace.status = "FALLBACK_AFTER_MCP_ERR (401 unauthenticated — safety simulated)"
        else:
            fb_trace.provider = f"{self.provider_name} (Read-Only Guardrail)"
            fb_trace.status = "SIMULATED_SAFE_NO_ORDER"
        return cart, fb_trace

    async def get_order_tracking(self, mcp_order_ref: str) -> Tuple[Dict[str, Any], MCPTraceEntry]:
        track, fb_trace = await self.fallback.get_order_tracking(mcp_order_ref)
        fb_trace.provider = f"{self.provider_name} -> {self.fallback.provider_name}"
        if not self._has_auth():
            fb_trace.status = "FALLBACK_AFTER_MCP_ERR (401 unauthenticated)"
        else:
            fb_trace.status = "SIMULATED_CORRIDOR_TRACKING"
        return track, fb_trace


_live_provider_cache: Dict[Tuple[str, str], LiveSwiggyMCPProvider] = {}


def get_commerce_provider() -> CommerceProvider:
    settings = get_settings()
    if settings.USE_LIVE_MCP:
        key = (settings.SWIGGY_MCP_URL, settings.SWIGGY_MCP_TOKEN)
        prov = _live_provider_cache.get(key)
        if prov is None:
            prov = LiveSwiggyMCPProvider(
                mcp_url=settings.SWIGGY_MCP_URL,
                mcp_token=settings.SWIGGY_MCP_TOKEN,
            )
            _live_provider_cache[key] = prov
        return prov
    return VadodaraSeedProvider()
