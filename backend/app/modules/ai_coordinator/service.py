import json
import re
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.domain import AuditLayer, BatchAuditLog, BatchStatus, CampusPod, CityRunBatch, DietaryTag, utcnow
from app.modules.mcp_client.provider import CommerceProvider
from app.schemas.common import (
    AIComboItem,
    AIComboRecommendation,
    AIDiscoverFilters,
    AIDiscoverRequest,
    AIDiscoverResponse,
    MCPTraceEntry,
)


_FILLER_WORDS = {
    "find",
    "search",
    "show",
    "get",
    "give",
    "me",
    "some",
    "good",
    "best",
    "craving",
    "want",
    "looking",
    "please",
    "options",
    "option",
    "combo",
    "combos",
    "dish",
    "dishes",
    "food",
    "meal",
    "meals",
    "for",
    "with",
    "in",
    "near",
    "at",
    "around",
    "the",
    "a",
    "an",
}


def _extract_search_query(prompt: str) -> str:
    cleaned = f" {prompt.lower()} "
    # Strip budget expressions
    cleaned = re.sub(r"(?:under|below|max|within)\s*(?:₹|rs\.?|inr)?\s*\d{2,4}\b", " ", cleaned)
    cleaned = re.sub(r"(?:₹|rs\.?|inr)\s*\d{2,4}\b", " ", cleaned)
    cleaned = re.sub(r"\b\d{2,4}\s*(?:rs|inr|rupees|each|per\s*person)\b", " ", cleaned)
    # Strip group-size expressions
    cleaned = re.sub(
        r"\b(?:for\s+)?\d{1,2}\s*(?:roommates?|friends?|people|persons?|students?|guys|girls)\b",
        " ",
        cleaned,
    )
    cleaned = re.sub(r"\bfor\s+\d{1,2}\b", " ", cleaned)
    # Strip dietary filter phrases
    for phrase in (
        r"\bpure[\s-]+veg\b",
        r"\bveg\s+only\b",
        r"\bnon[\s-]+veg\b",
        r"\bvegetarian\b",
        r"\bno\s+onion\b",
        r"\bno\s+garlic\b",
        r"\bnorth[\s-]+east\b",
        r"\bnortheast\b",
        r"\bsattvik\b",
        r"\bjain\b",
        r"\bhalal\b",
        r"\bveg\b",
    ):
        cleaned = re.sub(phrase, " ", cleaned)

    tokens = [t for t in re.split(r"[^a-z0-9-]+", cleaned) if t]
    kept: List[str] = []
    for tok in tokens:
        if tok in _FILLER_WORDS:
            continue
        if tok in ("or", "and") and (not kept or kept[-1] in ("or", "and")):
            continue
        kept.append(tok)
    while kept and kept[-1] in ("or", "and"):
        kept.pop()
    return " ".join(kept).strip()


def _token_in_blob(token: str, blob: str) -> bool:
    if token in blob:
        return True
    if len(token) > 3 and token.endswith("s") and token[:-1] in blob:
        return True
    if len(token) >= 3 and f"{token}s" in blob:
        return True
    return False


def _score_item_relevance(
    search_query: str,
    item_name: str,
    category: str,
    restaurant_name: str,
    cuisine_tags: List[str],
    keywords: List[str],
    from_search_menu: bool = False,
) -> int:
    q = " ".join(search_query.strip().lower().split())
    if not q:
        return 1
    dish_blob = " ".join(
        [
            item_name,
            category,
            " ".join(keywords),
        ]
    ).lower()
    rest_blob = restaurant_name.lower()

    clauses = [c.strip() for c in re.split(r"\s+\bor\b\s+|,", q) if c.strip()]
    best = 0
    for clause in clauses:
        if clause in dish_blob:
            best = max(best, 120)
            continue
        raw_tokens = [t for t in re.split(r"[^a-z0-9]+", clause) if len(t) >= 2 and t not in {"and", "with", "the"}]
        if not raw_tokens:
            continue
        hits = sum(1 for tok in raw_tokens if _token_in_blob(tok, dish_blob))
        if hits == len(raw_tokens):
            best = max(best, 90 + hits * 10)
        elif len(raw_tokens) >= 3 and hits >= len(raw_tokens) - 1:
            best = max(best, 60 + hits * 10)

    if best == 0 and from_search_menu:
        # Swiggy's own search_menu already matched this live dish to the search_query
        return 25
    return best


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
        if any(w in text for w in ["non-veg", "non veg", "chicken", "mutton", "pork", "egg", "biryani", "fish"]):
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
    if not gm:
        gm = re.search(r"\bfor\s+(\d{1,2})\b", text)
    if gm:
        group_size = max(1, min(int(gm.group(1)), 20))

    search_query = _extract_search_query(prompt)

    # Extract cuisine keywords (preserve arbitrary query terms as well as preset keywords)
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
        "cold coffee",
        "coffee",
        "latte",
        "shake",
        "late night",
        "late-night",
        "north-east",
        "healthy",
        "gym",
    ]
    cuisine_keywords = [kw for kw in known_keywords if kw in text]
    if search_query:
        for clause in re.split(r"\s+\bor\b\s+|,", search_query):
            c = clause.strip()
            if c and c not in cuisine_keywords:
                cuisine_keywords.append(c)

    return AIDiscoverFilters(
        search_query=search_query,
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
        'search_query (short cleaned dish/cuisine phrase), '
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
                search_query = str(parsed.get("search_query") or "").strip().lower() or _extract_search_query(prompt)
                return AIDiscoverFilters(
                    search_query=search_query,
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
    used_single_session = False
    if hasattr(provider, "discover_with_menus"):
        restaurants, session_traces = await provider.discover_with_menus(
            area="Parul University, Waghodia",
            dietary_tags=[t.value for t in filters.dietary_tags],
            max_budget_inr=filters.max_budget_per_person_inr,
            cuisine_keywords=filters.cuisine_keywords,
            raw_prompt=payload.prompt,
            search_query=filters.search_query,
        )
        traces.extend(session_traces)
        used_single_session = True
    else:
        restaurants, disc_trace = await provider.discover_restaurants(
            area="Parul University, Waghodia",
            dietary_tags=[t.value for t in filters.dietary_tags],
            max_budget_inr=filters.max_budget_per_person_inr,
            cuisine_keywords=filters.cuisine_keywords,
            search_query=filters.search_query,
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
    batch_by_name: Dict[str, tuple[CityRunBatch, CampusPod]] = {}
    for b, p in batch_rows:
        if b.restaurant_id not in batch_by_restaurant:
            batch_by_restaurant[b.restaurant_id] = (b, p)
        norm_b_name = b.restaurant_name.strip().lower()
        if norm_b_name not in batch_by_name:
            batch_by_name[norm_b_name] = (b, p)

    recommendations: List[AIComboRecommendation] = []
    filter_tags = {t.value for t in filters.dietary_tags}
    kw_set = set(filters.cuisine_keywords)

    loaded_menus: List[tuple[Dict[str, Any], Dict[str, Any]]] = []
    for rest in restaurants:
        if used_single_session or (
            rest.get("menu") and not str(rest.get("restaurant_id", "")).startswith("swiggy-vdr-")
        ):
            menu_data = rest
        else:
            menu_data, menu_trace = await provider.get_menu(rest["restaurant_id"])
            traces.append(menu_trace)
        if not menu_data or not menu_data.get("menu"):
            continue
        loaded_menus.append((rest, menu_data))

    def _collect_recs(
        enforce_tags: set[str],
        menu_pairs: List[tuple[Dict[str, Any], Dict[str, Any]]],
        require_relevance: bool = True,
    ) -> List[tuple[int, AIComboRecommendation]]:
        scored: List[tuple[int, AIComboRecommendation]] = []
        for rest, menu_data in menu_pairs:
            is_live_mcp = bool(rest.get("is_live_mcp") or menu_data.get("is_live_mcp"))
            matched_batch_pair = batch_by_restaurant.get(rest["restaurant_id"]) or batch_by_name.get(
                str(rest.get("restaurant_name", "")).strip().lower()
            )
            batch = matched_batch_pair[0] if matched_batch_pair else None
            pod = matched_batch_pair[1] if matched_batch_pair else None

            pooled_fee = batch.pooled_fee_inr if batch else 20
            solo_fee = batch.solo_fee_inr if batch else 85
            current_orders = batch.current_orders if batch else (1 if is_live_mcp else 10)
            target_orders = batch.target_orders if batch else 20
            run_slot = (
                batch.run_slot
                if batch
                else ("Swiggy Live • Open New Pod Batch" if is_live_mcp else "7:30 PM Dinner Run")
            )
            batch_eligible = bool(
                (
                    batch
                    and batch.status in (BatchStatus.OPEN, BatchStatus.EXTENDED)
                    and (batch.current_orders + filters.group_size <= batch.max_capacity)
                )
                or (is_live_mcp and batch is None)
            )

            for m in menu_data["menu"]:
                item_tag = m["dietary_tag"]
                if enforce_tags:
                    if DietaryTag.HALAL.value in enforce_tags and item_tag != DietaryTag.HALAL.value:
                        if DietaryTag.NON_VEG.value not in enforce_tags:
                            continue
                    elif item_tag not in enforce_tags:
                        if not (DietaryTag.NON_VEG.value in enforce_tags and item_tag == DietaryTag.HALAL.value):
                            continue

                rel_score = _score_item_relevance(
                    search_query=filters.search_query,
                    item_name=m["item_name"],
                    category=str(m.get("category") or ""),
                    restaurant_name=rest["restaurant_name"],
                    cuisine_tags=rest.get("cuisine_tags", []),
                    keywords=m.get("keywords", []),
                    from_search_menu=bool(m.get("from_search_menu")),
                )
                if require_relevance and filters.search_query and rel_score <= 0:
                    continue

                unit_price = int(m["unit_price_inr"])
                food_total_for_group = unit_price * filters.group_size
                delivery_share_per_person = pooled_fee
                total_per_person = unit_price + delivery_share_per_person
                solo_total_per_person = unit_price + solo_fee
                savings_per_person = solo_total_per_person - total_per_person
                within_budget = total_per_person <= filters.max_budget_per_person_inr
                over_budget_by = max(0, total_per_person - filters.max_budget_per_person_inr)

                item_kw_haystack = (
                    f"{m['item_name']} {rest['restaurant_name']} {' '.join(m.get('keywords', []))}"
                ).lower()
                kw_hits = [kw for kw in kw_set if kw in item_kw_haystack]

                reason_parts = []
                if is_live_mcp:
                    reason_parts.append("Swiggy Live MCP")
                if kw_hits:
                    reason_parts.append(f"Matches {', '.join(kw_hits[:2])}")
                elif filters.search_query and m.get("from_search_menu"):
                    reason_parts.append(f"Swiggy match for '{filters.search_query}'")
                if m.get("protein_g"):
                    reason_parts.append(f"{m['protein_g']}g protein")
                if batch and pod:
                    reason_parts.append(f"{pod.short_name} batch ({current_orders}/{target_orders})")
                elif is_live_mcp:
                    reason_parts.append("Open New Pod Batch")
                if over_budget_by > 0:
                    reason_parts.append(f"Over Budget by ₹{over_budget_by}")
                reason_parts.append(f"Saves ₹{savings_per_person}/person vs solo ₹{solo_fee}")

                scored.append(
                    (
                        rel_score,
                        AIComboRecommendation(
                            restaurant_id=rest["restaurant_id"],
                            restaurant_name=rest["restaurant_name"],
                            restaurant_area=rest["restaurant_area"],
                            distance_km=rest["distance_km"],
                            batch_id=batch.id if batch else None,
                            run_slot=run_slot,
                            is_live_mcp=is_live_mcp,
                            current_orders=current_orders,
                            target_orders=target_orders,
                            pooled_fee_inr=pooled_fee,
                            solo_fee_inr=solo_fee,
                            item=AIComboItem(
                                mcp_item_id=m["mcp_item_id"],
                                item_name=m["item_name"],
                                unit_price_inr=unit_price,
                                dietary_tag=DietaryTag(item_tag),
                                category=m.get("category"),
                                description=m.get("description"),
                                image_url=m.get("image_url"),
                                variant_summary=m.get("variant_summary"),
                                in_stock=bool(m.get("in_stock", True)),
                                protein_g=m.get("protein_g"),
                                calories=m.get("calories"),
                            ),
                            food_total_for_group_inr=food_total_for_group,
                            delivery_share_per_person_inr=delivery_share_per_person,
                            total_per_person_inr=total_per_person,
                            solo_total_per_person_inr=solo_total_per_person,
                            savings_per_person_inr=savings_per_person,
                            within_budget=within_budget,
                            over_budget_by_inr=over_budget_by,
                            batch_eligible=batch_eligible,
                            match_reason=" • ".join(reason_parts),
                        ),
                    )
                )
        return scored

    scored_recs = _collect_recs(filter_tags, loaded_menus, require_relevance=True)
    if not scored_recs and filter_tags and not payload.dietary_tags:
        scored_recs = _collect_recs(set(), loaded_menus, require_relevance=True)

    # Sort: highest relevance score first, within_budget first, batch_eligible first, lowest total_per_person
    scored_recs.sort(
        key=lambda pair: (
            -pair[0],
            not pair[1].within_budget,
            not pair[1].batch_eligible,
            pair[1].total_per_person_inr,
        )
    )
    recommendations = [pair[1] for pair in scored_recs]
    top_recs = recommendations[:9]

    live_hits = [t for t in traces if t.layer == "SWIGGY_MCP" and t.status == "OK_LIVE_MCP"]
    mcp_err_traces = [t for t in traces if t.layer == "SWIGGY_MCP" and "FALLBACK_AFTER_MCP_ERR" in t.status]
    if live_hits and any(t.cache == "REDIS_HIT" for t in live_hits):
        source_badge = "SWIGGY_MCP_REDIS + PYTHON_SPLIT"
    elif live_hits:
        source_badge = "SWIGGY_MCP_LIVE + PYTHON_SPLIT"
    else:
        source_badge = "SEED_FALLBACK + PYTHON_SPLIT"

    def _friendly_mcp_banner() -> str:
        raw_status = mcp_err_traces[-1].status.lower() if mcp_err_traces else ""
        if any(tok in raw_status for tok in ("401", "unauthenticated", "-32001", "auth_expired")):
            return "Swiggy MCP is not signed in — showing campus fallback options while live search awaits sign-in"
        if any(
            tok in raw_status
            for tok in ("cooldown", "429", "-32000", "-32603", "rate", "server returned an error")
        ):
            return (
                "Swiggy MCP gateway is cooling down (rate-limit window active) — "
                "showing campus fallback options while live search resets"
            )
        return "Swiggy MCP live search is temporarily unavailable — showing campus fallback options"

    notice: Optional[str] = None
    popular_alternatives: List[AIComboRecommendation] = []
    if not top_recs and filters.search_query:
        if mcp_err_traces and not live_hits:
            notice = (
                f"No exact match for '{filters.search_query}' in active campus batches. "
                f"{_friendly_mcp_banner()}"
            )
        else:
            notice = (
                f"No exact match for '{filters.search_query}' in active seeded batches — "
                "showing popular campus combos below"
            )
        from app.modules.mcp_client.catalog import VADODARA_RESTAURANTS

        pop_pairs = [(r, r) for r in VADODARA_RESTAURANTS]
        pop_scored = _collect_recs(filter_tags or set(), pop_pairs, require_relevance=False)
        if not pop_scored and filter_tags and not payload.dietary_tags:
            pop_scored = _collect_recs(set(), pop_pairs, require_relevance=False)
        pop_scored.sort(
            key=lambda pair: (
                not pair[1].within_budget,
                not pair[1].batch_eligible,
                pair[1].total_per_person_inr,
            )
        )
        popular_alternatives = [pair[1] for pair in pop_scored[:3]]
    elif mcp_err_traces and not live_hits:
        notice = _friendly_mcp_banner()
    traces.append(
        MCPTraceEntry(
            layer="RASADHARA_ENGINE",
            provider="RasadharaSplitAndEligibilityEngine",
            tool="rasadhara.python_split_and_eligibility",
            status="OK",
            latency_ms=4,
            request={
                "search_query": filters.search_query,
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

    live_mcp_traces = [
        t for t in traces
        if t.layer == "SWIGGY_MCP" and t.status == "OK_LIVE_MCP" and t.cache == "MISS"
    ]
    if live_mcp_traces:
        default_batch_id = batch_rows[0][0].id if batch_rows else None
        for t in live_mcp_traces:
            db.add(
                BatchAuditLog(
                    batch_id=default_batch_id,
                    layer=AuditLayer.SWIGGY_MCP,
                    action=t.tool,
                    summary=f"Live Swiggy MCP {t.tool} ({t.latency_ms} ms)",
                    payload_json={
                        "source": "SWIGGY_MCP",
                        "tool": t.tool,
                        "latency_ms": t.latency_ms,
                        "cache": t.cache,
                        "response_snippet": t.response_preview,
                        "timestamp": t.timestamp,
                    },
                )
            )
        await db.commit()

    return AIDiscoverResponse(
        filters=filters,
        source_badge=source_badge,
        recommendations=top_recs,
        popular_alternatives=popular_alternatives,
        notice=notice,
        mcp_traces=traces,
    )
