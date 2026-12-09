import json
import re
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.domain import BatchStatus, CampusPod, CityRunBatch, DietaryTag, utcnow
from app.modules.mcp_client.provider import CommerceProvider
from app.schemas.common import (
    AIComboItem,
    AIComboRecommendation,
    AIDiscoverFilters,
    AIDiscoverRequest,
    AIDiscoverResponse,
    MCPTraceEntry,
)


def _deterministic_parse_prompt(
    prompt: str,
    explicit_budget: Optional[int],
    explicit_tags: Optional[List[DietaryTag]],
) -> AIDiscoverFilters:
    text = prompt.lower()

    # Extract dietary tags
    tags: List[DietaryTag] = list(explicit_tags or [])
    if not tags:
        if any(w in text for w in ["jain", "no onion", "no garlic", "sattvik"]):
            tags.append(DietaryTag.JAIN)
        if any(w in text for w in ["pure veg", "pure-veg", "vegetarian", "veg only", "veg"]):
            if "non-veg" not in text and "non veg" not in text:
                tags.append(DietaryTag.PURE_VEG)
        if any(w in text for w in ["non-veg", "non veg", "chicken", "mutton", "pork", "egg", "biryani", "protein"]):
            if "veg only" not in text and "paneer" not in text:
                tags.append(DietaryTag.NON_VEG)
        if "halal" in text:
            tags.append(DietaryTag.HALAL)
        if any(w in text for w in ["north-east", "northeast", "north east", "momo", "thukpa", "himalayan"]):
            tags.append(DietaryTag.NORTH_EAST)

    # Extract budget per person (e.g. "under 180", "₹180", "rs 200", "below 160")
    budget = explicit_budget
    if budget is None:
        m = re.search(r"(?:under|below|max|within|rs\.?|₹)\s*(\d{2,4})", text)
        if not m:
            m = re.search(r"(\d{2,4})\s*(?:rs|inr|rupees|each|per person)", text)
        budget = int(m.group(1)) if m else 200
        budget = max(80, min(budget, 1500))

    # Extract group size (e.g. "for 3 roommates", "4 friends", "for 2")
    group_size = 1
    gm = re.search(r"(?:for\s+)?(\d{1,2})\s*(?:roommates?|friends?|people|persons?|students?|guys|girls)", text)
    if gm:
        group_size = max(1, min(int(gm.group(1)), 20))

    # Extract cuisine keywords
    known_keywords = [
        "biryani",
        "protein",
        "high-protein",
        "bowl",
        "bowls",
        "chicken",
        "paneer",
        "jain",
        "thali",
        "khichdi",
        "momo",
        "momos",
        "thukpa",
        "pizza",
        "pasta",
        "late night",
        "late-night",
        "north-east",
        "healthy",
        "gym",
    ]
    cuisine_keywords = [kw for kw in known_keywords if kw in text]

    return AIDiscoverFilters(
        dietary_tags=list(dict.fromkeys(tags)),
        max_budget_per_person_inr=budget,
        group_size=group_size,
        cuisine_keywords=cuisine_keywords,
        parser_mode="DETERMINISTIC_FALLBACK",
    )


async def _parse_with_gemini_if_configured(
    prompt: str,
    explicit_budget: Optional[int],
    explicit_tags: Optional[List[DietaryTag]],
) -> AIDiscoverFilters:
    settings = get_settings()
    if not settings.GEMINI_API_KEY:
        return _deterministic_parse_prompt(prompt, explicit_budget, explicit_tags)

    schema_instruction = (
        "Extract structured campus food discovery filters from the user prompt. "
        "Return ONLY valid JSON with keys: "
        'dietary_tags (subset of ["PURE_VEG","JAIN","NON_VEG","HALAL","NORTH_EAST"]), '
        "max_budget_per_person_inr (integer), group_size (integer >= 1), cuisine_keywords (array of short lowercase strings)."
    )
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.0-flash:generateContent?key={settings.GEMINI_API_KEY}"
    )
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(
                url,
                json={
                    "contents": [{"parts": [{"text": f"{schema_instruction}\n\nPrompt: {prompt}"}]}],
                    "generationConfig": {
                        "responseMimeType": "application/json",
                        "temperature": 0.1,
                    },
                },
            )
            if resp.status_code == 200:
                body = resp.json()
                raw_text = body["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(raw_text)
                valid_tags = []
                for t in parsed.get("dietary_tags", []):
                    try:
                        valid_tags.append(DietaryTag(t))
                    except ValueError:
                        pass
                if explicit_tags:
                    valid_tags = list(explicit_tags)
                budget = explicit_budget or int(parsed.get("max_budget_per_person_inr", 200))
                group_size = max(1, int(parsed.get("group_size", 1)))
                keywords = [str(k).lower() for k in parsed.get("cuisine_keywords", []) if k]
                return AIDiscoverFilters(
                    dietary_tags=valid_tags,
                    max_budget_per_person_inr=max(60, min(budget, 1500)),
                    group_size=min(group_size, 20),
                    cuisine_keywords=keywords,
                    parser_mode="GEMINI_STRUCTURED",
                )
    except Exception:
        pass

    return _deterministic_parse_prompt(prompt, explicit_budget, explicit_tags)


async def discover_ai_combos(
    db: AsyncSession,
    payload: AIDiscoverRequest,
    provider: CommerceProvider,
) -> AIDiscoverResponse:
    """
    1. Parse natural language prompt into strict Pydantic filters (Gemini or zero-key parser).
    2. Query Swiggy Food MCP CommerceProvider for Vadodara restaurants & menus.
    3. Match against active PostgreSQL city_run_batches and run ALL rupee splits & eligibility in Python.
    """
    filters = await _parse_with_gemini_if_configured(
        payload.prompt,
        payload.max_budget_per_person_inr,
        payload.dietary_tags,
    )

    traces: List[MCPTraceEntry] = []
    restaurants, disc_trace = await provider.discover_restaurants(
        area="Parul University, Waghodia",
        dietary_tags=[t.value for t in filters.dietary_tags],
        max_budget_inr=filters.max_budget_per_person_inr,
        cuisine_keywords=filters.cuisine_keywords,
    )
    traces.append(disc_trace)

    # Fetch live batches from PostgreSQL (optionally filtered by pod_code)
    batch_stmt = (
        select(CityRunBatch, CampusPod)
        .join(CampusPod, CityRunBatch.pod_id == CampusPod.id)
        .where(CityRunBatch.status.in_([BatchStatus.OPEN, BatchStatus.EXTENDED, BatchStatus.LOCKED, BatchStatus.DISPATCHED]))
        .order_by(CityRunBatch.current_orders.desc())
    )
    if payload.pod_code:
        batch_stmt = batch_stmt.where(CampusPod.code == payload.pod_code)

    batch_rows = (await db.execute(batch_stmt)).all()
    if not batch_rows and payload.pod_code:
        # Fallback to all pods if selected pod has no batch for a discovered restaurant
        batch_rows = (
            await db.execute(
                select(CityRunBatch, CampusPod)
                .join(CampusPod, CityRunBatch.pod_id == CampusPod.id)
                .where(CityRunBatch.status.in_([BatchStatus.OPEN, BatchStatus.EXTENDED]))
            )
        ).all()

    batch_by_restaurant: Dict[str, tuple[CityRunBatch, CampusPod]] = {}
    for b, p in batch_rows:
        if b.restaurant_id not in batch_by_restaurant:
            batch_by_restaurant[b.restaurant_id] = (b, p)

    recommendations: List[AIComboRecommendation] = []
    filter_tags = {t.value for t in filters.dietary_tags}
    kw_set = set(filters.cuisine_keywords)

    for rest in restaurants:
        menu_data, menu_trace = await provider.get_menu(rest["restaurant_id"])
        traces.append(menu_trace)
        if not menu_data:
            continue

        matched_batch_pair = batch_by_restaurant.get(rest["restaurant_id"])
        batch = matched_batch_pair[0] if matched_batch_pair else None
        pod = matched_batch_pair[1] if matched_batch_pair else None

        pooled_fee = batch.pooled_fee_inr if batch else 20
        solo_fee = batch.solo_fee_inr if batch else 85
        current_orders = batch.current_orders if batch else 10
        target_orders = batch.target_orders if batch else 20
        run_slot = batch.run_slot if batch else "7:30 PM Dinner Run"
        batch_eligible = bool(
            batch
            and batch.status in (BatchStatus.OPEN, BatchStatus.EXTENDED)
            and (batch.current_orders + filters.group_size <= batch.max_capacity)
        )

        # Pick best matching menu items strictly verified in Python
        for m in menu_data["menu"]:
            item_tag = m["dietary_tag"]
            # Dietary check in Python
            if filter_tags:
                if DietaryTag.HALAL.value in filter_tags and item_tag != DietaryTag.HALAL.value:
                    if DietaryTag.NON_VEG.value not in filter_tags:
                        continue
                elif item_tag not in filter_tags:
                    # Allow HALAL when user asked for NON_VEG
                    if not (DietaryTag.NON_VEG.value in filter_tags and item_tag == DietaryTag.HALAL.value):
                        continue

            unit_price = int(m["unit_price_inr"])
            # Deterministic Python rupee split math (never computed by LLM)
            food_total_for_group = unit_price * filters.group_size
            delivery_share_per_person = pooled_fee
            total_per_person = unit_price + delivery_share_per_person
            solo_total_per_person = unit_price + solo_fee
            savings_per_person = solo_total_per_person - total_per_person
            within_budget = total_per_person <= filters.max_budget_per_person_inr

            item_kw_haystack = (m["item_name"] + " " + " ".join(m.get("keywords", []))).lower()
            kw_hits = [kw for kw in kw_set if kw in item_kw_haystack]

            reason_parts = []
            if kw_hits:
                reason_parts.append(f"Matches {', '.join(kw_hits)}")
            if m.get("protein_g"):
                reason_parts.append(f"{m['protein_g']}g protein")
            if batch and pod:
                reason_parts.append(f"{pod.short_name} batch ({current_orders}/{target_orders})")
            reason_parts.append(f"Saves ₹{savings_per_person}/person vs solo ₹{solo_fee}")

            recommendations.append(
                AIComboRecommendation(
                    restaurant_id=rest["restaurant_id"],
                    restaurant_name=rest["restaurant_name"],
                    restaurant_area=rest["restaurant_area"],
                    distance_km=rest["distance_km"],
                    batch_id=batch.id if batch else None,
                    run_slot=run_slot,
                    current_orders=current_orders,
                    target_orders=target_orders,
                    pooled_fee_inr=pooled_fee,
                    solo_fee_inr=solo_fee,
                    item=AIComboItem(
                        mcp_item_id=m["mcp_item_id"],
                        item_name=m["item_name"],
                        unit_price_inr=unit_price,
                        dietary_tag=DietaryTag(item_tag),
                        protein_g=m.get("protein_g"),
                        calories=m.get("calories"),
                    ),
                    food_total_for_group_inr=food_total_for_group,
                    delivery_share_per_person_inr=delivery_share_per_person,
                    total_per_person_inr=total_per_person,
                    solo_total_per_person_inr=solo_total_per_person,
                    savings_per_person_inr=savings_per_person,
                    within_budget=within_budget,
                    batch_eligible=batch_eligible,
                    match_reason=" • ".join(reason_parts),
                )
            )

    # Sort: within_budget first, batch_eligible first, keyword match, lowest total_per_person
    recommendations.sort(
        key=lambda r: (
            not r.within_budget,
            not r.batch_eligible,
            r.total_per_person_inr,
        )
    )

    top_recs = recommendations[:9]
    traces.append(
        MCPTraceEntry(
            layer="RASADHARA_ENGINE",
            provider="RasadharaSplitAndEligibilityEngine",
            tool="rasadhara.python_split_and_eligibility",
            status="OK",
            latency_ms=4,
            request={
                "group_size": filters.group_size,
                "max_budget_per_person_inr": filters.max_budget_per_person_inr,
                "dietary_tags": [t.value for t in filters.dietary_tags],
            },
            response_preview={
                "evaluated_items": len(recommendations),
                "within_budget_count": sum(1 for r in top_recs if r.within_budget),
                "batch_eligible_count": sum(1 for r in top_recs if r.batch_eligible),
                "split_engine": "Python deterministic arithmetic (never LLM)",
            },
            timestamp=utcnow().isoformat(),
        )
    )

    return AIDiscoverResponse(
        filters=filters,
        recommendations=top_recs,
        mcp_traces=traces,
    )
