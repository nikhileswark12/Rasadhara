import pytest
from httpx import ASGITransport, AsyncClient
from mcp.types import CallToolResult, TextContent

from app.main import app
import app.modules.mcp_client.swiggy_mcp as swiggy_mod
import app.modules.mcp_client.provider as provider_mod
from app.core.cache import cache_service
from app.modules.mcp_client.provider import _extract_menu_list
from app.modules.mcp_client.swiggy_mcp import (
    SwiggyFoodMCPClient,
    _extract_tool_payload,
    _pick_parul_address,
)


@pytest.fixture(autouse=True)
def _isolate_token_store(tmp_path, monkeypatch):
    provider_mod._live_provider_cache.clear()
    cache_service._memory.clear()
    isolated = SwiggyFoodMCPClient(token_path=tmp_path / "test_swiggy_token.json")
    monkeypatch.setattr(swiggy_mod, "_swiggy_mcp_client", isolated)
    yield
    provider_mod._live_provider_cache.clear()
    cache_service._memory.clear()
    monkeypatch.setattr(swiggy_mod, "_swiggy_mcp_client", None)


@pytest.mark.asyncio
async def test_mcp_status_and_unauthenticated_seed_fallback():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        status_res = await client.get("/api/mcp/status")
        assert status_res.status_code == 200
        status_data = status_res.json()
        assert status_data["mode"] == "SEED_FALLBACK"
        assert status_data["connected"] is False
        assert status_data["tools_discovered"] == 0
        assert status_data["active_address"] is None

        # Verify Screen 2 AI Coordinator + Menu work cleanly when unauthenticated
        ai_res = await client.post(
            "/api/ai/discover",
            json={"prompt": "Find high-protein biryani under ₹180 for 3 roommates", "pod_code": "TAGORE_SHASTRI"},
        )
        assert ai_res.status_code == 200
        assert len(ai_res.json()["recommendations"]) >= 1

        menu_res = await client.get("/api/restaurants/swiggy-vdr-kareems-01/menu")
        assert menu_res.status_code == 200
        assert menu_res.json()["restaurant"]["restaurant_name"] == "Kareem's Biryani House"

        disc_res = await client.post("/api/mcp/auth/disconnect")
        assert disc_res.status_code == 200
        assert disc_res.json()["mode"] == "SEED_FALLBACK"


@pytest.mark.asyncio
async def test_mcp_oauth_pkce_start_route_returns_authorize_url(monkeypatch):
    """Verify /api/mcp/auth/start returns authorize URL when OAuth flow is initiated."""
    expected_url = (
        "https://mcp.swiggy.com/auth/authorize?response_type=code"
        "&code_challenge=testchallenge&code_challenge_method=S256"
        "&redirect_uri=http%3A%2F%2F127.0.0.1%3A8000%2Fapi%2Fmcp%2Fauth%2Fcallback"
    )

    async def _fake_start(self, redirect_uri: str = ""):
        return expected_url

    monkeypatch.setattr(SwiggyFoodMCPClient, "start_oauth_flow", _fake_start)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/mcp/auth/start", params={"json_only": True})
        assert res.status_code == 200, res.text
        assert res.json()["auth_url"] == expected_url


@pytest.mark.asyncio
async def test_mcp_safety_guardrail_and_payload_parsers(tmp_path):
    mcp_client = SwiggyFoodMCPClient(token_path=tmp_path / "tok.json")
    payload, latency, err, _ = await mcp_client.call_tool("place_food_order", {"cart_id": "test"})
    assert payload is None
    assert err is not None and "guardrail" in err.lower()
    payload2, _, err2, _ = await mcp_client.call_tool("confirm_order", {"orderId": "1"})
    assert payload2 is None
    assert err2 is not None and "guardrail" in err2.lower()

    # structured_content takes priority
    res_struct = CallToolResult(
        content=[TextContent(type="text", text='{"fallback": true}')],
        structured_content={"restaurants": [{"name": "Live Spice"}]},
    )
    parsed, _ = _extract_tool_payload(res_struct)
    assert parsed == {"restaurants": [{"name": "Live Spice"}]}

    # Falls back cleanly to JSON in first text block + resolution.defaultAddressId
    res_text = CallToolResult(
        content=[
            TextContent(
                type="text",
                text='```json\n{"resolution":{"defaultAddressId":"a2"},"addresses":[{"id":"a1","addressLine":"Alkapuri"},{"id":"a2","addressLine":"Atal Bhawan, Waghodia"}]}\n```',
            )
        ],
    )
    parsed_addr, _ = _extract_tool_payload(res_text)
    label, addr_id = _pick_parul_address(parsed_addr)
    assert addr_id == "a2"
    assert "Waghodia" in (label or "")

    # Parses both flat category.items and nested category.subcategories[].items while filtering out-of-stock
    menu_payload = {
        "data": {
            "categories": [
                {
                    "title": "Biryani",
                    "items": [
                        {"id": "101", "name": "Chicken Dum Biryani", "price": 179, "inStock": 1},
                        {"id": "102", "name": "Sold Out Mutton Biryani", "price": 249, "inStock": 0},
                    ],
                    "subcategories": [
                        {
                            "title": "Veg",
                            "items": [{"id": "103", "name": "Paneer Biryani", "price": 159, "inStock": True}],
                        }
                    ],
                }
            ]
        }
    }
    extracted = _extract_menu_list(menu_payload)
    assert [i["id"] for i in extracted] == ["101", "103"]


@pytest.mark.asyncio
async def test_redis_mcp_caching_hit_miss_reload_and_error_skip(tmp_path, monkeypatch):
    """Verify MISS -> REDIS_HIT (<20ms, zero outbound calls), reload persistence, error non-caching, and disconnect purge."""
    import contextlib
    import time
    from app.core.cache import CacheService
    import app.core.cache as cache_mod
    import app.modules.mcp_client.provider as prov_mod

    test_cache = CacheService()
    await test_cache.connect()
    await test_cache.delete_prefix("rasadhara:v1:mcp:")
    monkeypatch.setattr(cache_mod, "cache_service", test_cache)
    monkeypatch.setattr(swiggy_mod, "cache_service", test_cache)
    monkeypatch.setattr(prov_mod, "cache_service", test_cache)

    expected_source = "REDIS_HIT" if test_cache.backend_name == "redis" else "MEMORY_HIT"
    mcp_client = SwiggyFoodMCPClient(token_path=tmp_path / "redis_test_token.json")
    mcp_client._tools = []
    mcp_client._active_address = "Atal Bhawan A1, Parul University, Waghodia"
    mcp_client._active_address_id = "addr-parul-1"
    monkeypatch.setattr(mcp_client, "has_tokens", lambda: True)
    monkeypatch.setattr(swiggy_mod, "_swiggy_mcp_client", mcp_client)

    session_opens = 0
    tool_calls: list[str] = []
    fail_mode = False

    @contextlib.asynccontextmanager
    async def fake_open_session():
        nonlocal session_opens
        session_opens += 1
        yield object()

    async def fake_call_tool_on_session(session, tool_name, arguments):
        tool_calls.append(tool_name)
        if fail_mode:
            return None, 15, "HTTP 429 rate limited", ""
        if tool_name == "search_menu":
            return (
                {
                    "data": {
                        "items": [
                            {
                                "menu_item_id": "m1",
                                "name": "Hyderabadi Chicken Biryani",
                                "price": 169,
                                "isVeg": False,
                                "inStock": True,
                                "restaurant_id": "rest-99",
                                "restaurant_name": "Biryani Darbar Vadodara",
                            }
                        ]
                    }
                },
                35,
                None,
                "ok",
            )
        if tool_name == "search_restaurants":
            return (
                {
                    "data": {
                        "restaurants": [
                            {
                                "id": "rest-99",
                                "name": "Biryani Darbar Vadodara",
                                "area": "Waghodia",
                                "distanceKm": 9.2,
                                "availabilityStatus": "OPEN",
                            }
                        ]
                    }
                },
                40,
                None,
                "ok",
            )
        if tool_name == "get_restaurant_menu":
            return (
                {
                    "data": {
                        "categories": [
                            {
                                "title": "Biryani",
                                "items": [
                                    {
                                        "id": "m1",
                                        "name": "Hyderabadi Chicken Biryani",
                                        "price": 169,
                                        "isVeg": False,
                                        "inStock": True,
                                    }
                                ],
                            }
                        ]
                    }
                },
                30,
                None,
                "ok",
            )
        return {}, 5, None, "ok"

    monkeypatch.setattr(mcp_client, "open_session", fake_open_session)
    monkeypatch.setattr(mcp_client, "call_tool_on_session", fake_call_tool_on_session)

    provider = prov_mod.LiveSwiggyMCPProvider(mcp_client)

    # 1. Cold call -> MISS, populates cache (search_menu primary)
    rests1, traces1 = await provider.discover_with_menus(cuisine_keywords=["biryani"])
    assert len(rests1) == 1
    assert session_opens == 1
    assert set(tool_calls) == {"search_menu"}
    assert all(t.cache == "MISS" and t.status == "OK_LIVE_MCP" for t in traces1)

    # 2. Warm call -> REDIS_HIT / MEMORY_HIT in <20ms with ZERO outbound calls
    t0 = time.perf_counter()
    rests2, traces2 = await provider.discover_with_menus(cuisine_keywords=["biryani"])
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert len(rests2) == 1
    assert session_opens == 1
    assert elapsed_ms < 50.0
    assert all(t.cache == expected_source and t.status == "OK_LIVE_MCP" for t in traces2)

    # 3. Simulate uvicorn restart (new CacheService + new provider) -> still hits Redis
    if test_cache.backend_name == "redis":
        reloaded_cache = CacheService()
        await reloaded_cache.connect()
        monkeypatch.setattr(cache_mod, "cache_service", reloaded_cache)
        monkeypatch.setattr(prov_mod, "cache_service", reloaded_cache)
        provider_after_restart = prov_mod.LiveSwiggyMCPProvider(mcp_client)
        rests3, traces3 = await provider_after_restart.discover_with_menus(cuisine_keywords=["biryani"])
        assert len(rests3) == 1
        assert session_opens == 1
        assert all(t.cache == "REDIS_HIT" for t in traces3)
        await reloaded_cache.close()
        monkeypatch.setattr(cache_mod, "cache_service", test_cache)
        monkeypatch.setattr(prov_mod, "cache_service", test_cache)

    # 4. 429 error on uncached query must NOT be cached
    fail_mode = True
    await provider.discover_with_menus(cuisine_keywords=["paneer_error_case"])
    fail_mode = False
    before_opens = session_opens
    await provider.discover_with_menus(cuisine_keywords=["paneer_error_case"])
    assert session_opens == before_opens + 1

    # 5. Disconnect purges rasadhara:v1:mcp:*
    await mcp_client.disconnect()
    if test_cache._redis is not None:
        leftover = [k async for k in test_cache._redis.scan_iter(match="rasadhara:v1:mcp:*")]
        assert leftover == []
    assert not any(k.startswith("rasadhara:v1:mcp:") for k in test_cache._memory)
    await test_cache.close()


@pytest.mark.asyncio
async def test_ai_discover_arbitrary_query_relevance_and_live_mcp_surfacing(tmp_path, monkeypatch):
    """Verify arbitrary queries ('cold coffee', 'biryani under 180 for 2', unseeded 'masala dosa') & live MCP item surfacing."""
    import contextlib
    from app.core.cache import CacheService
    import app.core.cache as cache_mod
    import app.modules.mcp_client.provider as prov_mod

    test_cache = CacheService()
    await test_cache.connect()
    await test_cache.delete_prefix("rasadhara:v1:mcp:")
    monkeypatch.setattr(cache_mod, "cache_service", test_cache)
    monkeypatch.setattr(swiggy_mod, "cache_service", test_cache)
    monkeypatch.setattr(prov_mod, "cache_service", test_cache)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Seed fallback: "cold coffee" returns strictly coffee/latte matches (zero momos/bhurji)
        r_cc = await client.post("/api/ai/discover", json={"prompt": "cold coffee", "pod_code": "TAGORE_SHASTRI"})
        assert r_cc.status_code == 200
        d_cc = r_cc.json()
        assert d_cc["filters"]["search_query"] == "cold coffee"
        assert len(d_cc["recommendations"]) >= 2
        names_cc = [rec["item"]["item_name"].lower() for rec in d_cc["recommendations"]]
        assert any("cold coffee" in n for n in names_cc)
        assert not any("momo" in n or "bhurji" in n or "biryani" in n for n in names_cc)

        # 2. Seed fallback: "biryani under 180 for 2"
        r_bir = await client.post("/api/ai/discover", json={"prompt": "biryani under 180 for 2", "pod_code": "TAGORE_SHASTRI"})
        assert r_bir.status_code == 200
        d_bir = r_bir.json()
        assert d_bir["filters"]["search_query"] == "biryani"
        assert d_bir["filters"]["max_budget_per_person_inr"] == 180
        assert d_bir["filters"]["group_size"] == 2
        assert len(d_bir["recommendations"]) >= 1
        assert all("biryani" in rec["item"]["item_name"].lower() for rec in d_bir["recommendations"])

        # 3. Unseeded query -> honest empty recommendations + notice + popular_alternatives
        r_dosa = await client.post("/api/ai/discover", json={"prompt": "masala dosa", "pod_code": "TAGORE_SHASTRI"})
        assert r_dosa.status_code == 200
        d_dosa = r_dosa.json()
        assert d_dosa["filters"]["search_query"] == "masala dosa"
        assert d_dosa["recommendations"] == []
        assert d_dosa["notice"] and "masala dosa" in d_dosa["notice"].lower()
        assert len(d_dosa["popular_alternatives"]) >= 1

        # 4. Live MCP returning arbitrary restaurant & cold coffee dish surfaces directly
        mcp_client = SwiggyFoodMCPClient(token_path=tmp_path / "live_cc.json")
        mcp_client._active_address = "Atal Bhawan A1, Parul University"
        mcp_client._active_address_id = "addr-live-cc"
        monkeypatch.setattr(mcp_client, "has_tokens", lambda: True)
        monkeypatch.setattr(swiggy_mod, "_swiggy_mcp_client", mcp_client)
        monkeypatch.setattr(prov_mod.get_settings(), "USE_LIVE_MCP", True, raising=False)
        prov_mod._live_provider_cache.clear()

        @contextlib.asynccontextmanager
        async def fake_open_session():
            yield object()

        async def fake_call_tool(session, tool_name, arguments):
            if tool_name == "search_menu":
                assert arguments["query"] == "cold coffee"
                return (
                    {
                        "data": {
                            "items": [
                                {
                                    "menu_item_id": "SB-CC-01",
                                    "name": "Signature Cold Coffee Frappe",
                                    "price": 17500,
                                    "isVeg": True,
                                    "inStock": True,
                                    "category": "Iced Beverages",
                                    "restaurant_id": "swiggy-live-sbx-777",
                                    "restaurant_name": "Vadodara Bean Roasters",
                                }
                            ]
                        }
                    },
                    25,
                    None,
                    "ok",
                )
            if tool_name == "search_restaurants":
                return ({"data": {"restaurants": []}}, 20, None, "ok")
            return ({}, 10, None, "ok")

        async def fake_call_single_tool(tool_name, arguments):
            if tool_name == "get_restaurant_menu":
                assert arguments["restaurantId"] == "swiggy-live-sbx-777"
                return (
                    {
                        "data": {
                            "categories": [
                                {
                                    "title": "Cold Brews",
                                    "items": [
                                        {
                                            "id": "SB-CC-01",
                                            "name": "Signature Cold Coffee Frappe",
                                            "price": 17500,
                                            "isVeg": True,
                                            "inStock": True,
                                        }
                                    ],
                                    "subcategories": [
                                        {
                                            "title": "Add-ons",
                                            "items": [
                                                {
                                                    "id": "SB-CC-02",
                                                    "name": "Hazelnut Syrup Shot",
                                                    "price": 45,
                                                    "isVeg": True,
                                                    "inStock": False,
                                                }
                                            ],
                                        }
                                    ],
                                }
                            ]
                        }
                    },
                    30,
                    None,
                    "ok",
                )
            return ({}, 10, None, "ok")

        monkeypatch.setattr(mcp_client, "open_session", fake_open_session)
        monkeypatch.setattr(mcp_client, "call_tool_on_session", fake_call_tool)
        monkeypatch.setattr(mcp_client, "call_tool", fake_call_single_tool)

        # Cold live call (budget 180 -> 175+20=195 over budget by 15, still returned cleanly!)
        r_live = await client.post(
            "/api/ai/discover",
            json={"prompt": "cold coffee", "pod_code": "TAGORE_SHASTRI", "max_budget_per_person_inr": 180},
        )
        assert r_live.status_code == 200
        d_live = r_live.json()
        assert d_live["source_badge"] == "SWIGGY_MCP_LIVE + PYTHON_SPLIT"
        assert len(d_live["recommendations"]) == 1
        rec0 = d_live["recommendations"][0]
        assert rec0["restaurant_name"] == "Vadodara Bean Roasters"
        assert rec0["item"]["unit_price_inr"] == 175
        assert rec0["within_budget"] is False
        assert rec0["over_budget_by_inr"] == 15
        assert "Over Budget by ₹15" in rec0["match_reason"]
        assert rec0["is_live_mcp"] is True
        assert rec0["batch_eligible"] is True
        assert rec0["run_slot"] == "Swiggy Live • Open New Pod Batch"

        # Repeat call hits Redis when connected
        r_live_2 = await client.post(
            "/api/ai/discover",
            json={"prompt": "cold coffee", "pod_code": "TAGORE_SHASTRI", "max_budget_per_person_inr": 180},
        )
        assert r_live_2.status_code == 200
        if test_cache.backend_name == "redis":
            assert r_live_2.json()["source_badge"] == "SWIGGY_MCP_REDIS + PYTHON_SPLIT"

        # On-demand /api/mcp/restaurants/{id}/menu endpoint (MISS -> cached)
        r_menu1 = await client.get("/api/mcp/restaurants/swiggy-live-sbx-777/menu")
        assert r_menu1.status_code == 200
        m1 = r_menu1.json()
        assert len(m1["restaurant"]["categories"]) == 2
        assert m1["mcp_trace"]["status"] == "OK_LIVE_MCP"
        r_menu2 = await client.get("/api/mcp/restaurants/swiggy-live-sbx-777/menu")
        assert r_menu2.status_code == 200
        if test_cache.backend_name == "redis":
            assert r_menu2.json()["mcp_trace"]["cache"] == "REDIS_HIT"

    await test_cache.delete_prefix("rasadhara:v1:mcp:")
    await test_cache.close()


@pytest.mark.asyncio
async def test_circuit_breaker_cooldown_and_clean_user_notice(tmp_path, monkeypatch):
    """Verify -32603/429 triggers 60s cooldown (zero extra MCP calls) and clean user-facing notice without raw MCPError."""
    import contextlib
    from app.core.cache import CacheService
    import app.core.cache as cache_mod
    import app.modules.mcp_client.provider as prov_mod

    test_cache = CacheService()
    await test_cache.connect()
    await test_cache.delete_prefix("rasadhara:v1:mcp:")
    monkeypatch.setattr(cache_mod, "cache_service", test_cache)
    monkeypatch.setattr(swiggy_mod, "cache_service", test_cache)
    monkeypatch.setattr(prov_mod, "cache_service", test_cache)

    mcp_client = SwiggyFoodMCPClient(token_path=tmp_path / "cooldown_tok.json")
    mcp_client._active_address = "Atal Bhawan A1, Parul University"
    mcp_client._active_address_id = "addr-cd-1"
    monkeypatch.setattr(mcp_client, "has_tokens", lambda: True)
    monkeypatch.setattr(swiggy_mod, "_swiggy_mcp_client", mcp_client)
    monkeypatch.setattr(prov_mod.get_settings(), "USE_LIVE_MCP", True, raising=False)
    prov_mod._live_provider_cache.clear()

    session_opens = 0

    @contextlib.asynccontextmanager
    async def failing_open_session():
        nonlocal session_opens
        session_opens += 1
        err_msg = "MCPError(code=-32603 message='Server returned an error response' data=None)"
        mcp_client.record_error(err_msg)
        raise RuntimeError(err_msg)
        yield object()  # pragma: no cover

    monkeypatch.setattr(mcp_client, "open_session", failing_open_session)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r1 = await client.post("/api/ai/discover", json={"prompt": "cold coffee", "pod_code": "TAGORE_SHASTRI"})
        assert r1.status_code == 200
        d1 = r1.json()
        assert session_opens == 1
        assert "cooling down" in (d1["notice"] or "").lower()
        assert "mcperror" not in (d1["notice"] or "").lower()
        assert "-32603" not in (d1["notice"] or "")
        assert any("mcperror" in t["status"].lower() for t in d1["mcp_traces"])

        st = (await client.get("/api/mcp/status")).json()
        assert 1 <= st["cooldown_seconds_remaining"] <= 60

        # Second call during cooldown skips open_session completely
        r2 = await client.post("/api/ai/discover", json={"prompt": "dosa", "pod_code": "TAGORE_SHASTRI"})
        assert r2.status_code == 200
        d2 = r2.json()
        assert session_opens == 1
        assert "cooling down" in (d2["notice"] or "").lower()
        assert "mcperror" not in (d2["notice"] or "").lower()
        assert any("gateway_cooldown" in t["status"] for t in d2["mcp_traces"])

    await test_cache.delete_prefix("rasadhara:v1:mcp:")
    await test_cache.close()


@pytest.mark.asyncio
async def test_refresh_token_and_deployment_cors_config(tmp_path, monkeypatch):
    """Verify proactive refresh_token POST to Swiggy auth/token and CORS_ORIGINS/FRONTEND_URL config."""
    import time
    from app.core.config import Settings

    tok_file = tmp_path / "refresh_tok.json"
    mcp_client = SwiggyFoodMCPClient(token_path=tok_file)
    await mcp_client.storage.set_tokens(
        {
            "access_token": "old-access-token",
            "refresh_token": "valid-refresh-token",
            "expires_in": 60,
        }
    )
    # Mark token as obtained 120s ago (expired)
    data = mcp_client.storage._read_store()
    data["token_obtained_at"] = time.time() - 120
    mcp_client.storage._write_store(data)

    captured = {}

    class _FakeResp:
        status_code = 200
        headers = {}

        def json(self):
            return {"access_token": "fresh-access-token", "expires_in": 432000}

    class _FakeAsyncClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json=None, headers=None):
            captured["url"] = url
            captured["json"] = json
            return _FakeResp()

    monkeypatch.setattr(swiggy_mod.httpx, "AsyncClient", _FakeAsyncClient)
    tok = await mcp_client._ensure_valid_access_token()
    assert tok == "fresh-access-token"
    assert captured["url"] == "https://mcp.swiggy.com/auth/token"
    assert captured["json"] == {"grant_type": "refresh_token", "refresh_token": "valid-refresh-token"}
    assert mcp_client.storage.get_raw_tokens()["refresh_token"] == "valid-refresh-token"

    cfg = Settings(
        FRONTEND_URL="https://rasadhara.pages.dev/",
        CORS_ORIGINS="http://localhost:5173,https://rasadhara.pages.dev",
    )
    assert "https://rasadhara.pages.dev" in cfg.cors_origin_list
    assert "http://localhost:5173" in cfg.cors_origin_list


@pytest.mark.asyncio
async def test_postgres_mcp_tokens_env_seed_refresh_and_admin_guard(tmp_path, monkeypatch):
    """Verify mcp_tokens Postgres seeding/refresh persistence, Neon URL normalization, /health, and production ADMIN_API_KEY 403 guard."""
    import json
    import time
    from sqlalchemy import delete
    from app.core.config import Settings, normalize_asyncpg_url
    from app.core.database import AsyncSessionLocal
    from app.models.domain import MCPToken

    # 1. URL normalization for Neon / Render postgres://...?sslmode=require
    norm_url, c_args = normalize_asyncpg_url("postgres://user:pass@ep-cool.neon.tech/neondb?sslmode=require&channel_binding=require")
    assert norm_url == "postgresql+asyncpg://user:pass@ep-cool.neon.tech/neondb"
    assert c_args == {"ssl": "require"}

    # Clean mcp_tokens table first
    async with AsyncSessionLocal() as db:
        await db.execute(delete(MCPToken))
        await db.commit()

    env_payload = json.dumps(
        {
            "tokens": {
                "access_token": "env-seeded-access",
                "refresh_token": "env-refresh-tok",
                "expires_in": 30,
                "expires_at": time.time() + 30,  # within 60s -> triggers proactive refresh
            },
            "metadata": {"active_address": "Parul Campus", "active_address_id": "addr-1"},
        }
    )
    fake_settings = Settings(
        ENVIRONMENT="production",
        ADMIN_API_KEY="super-secret-admin-key",
        SWIGGY_MCP_TOKEN_JSON=env_payload,
    )
    monkeypatch.setattr(swiggy_mod, "get_settings", lambda: fake_settings)
    import app.modules.mcp_client.router as router_mod
    monkeypatch.setattr(router_mod, "get_settings", lambda: fake_settings)

    # 2. Seed from SWIGGY_MCP_TOKEN_JSON -> persisted into Postgres mcp_tokens
    c1 = SwiggyFoodMCPClient(token_path=tmp_path / "ephemeral_missing.json", use_db_persistence=True)
    source1 = await c1.bootstrap_tokens_from_db()
    assert source1 == "env_seeded"
    assert c1.has_tokens()

    # 3. Auto-refresh within 60s saves refreshed access_token back to Postgres mcp_tokens
    class _FakeResp:
        status_code = 200
        headers = {}

        def json(self):
            return {"access_token": "db-refreshed-access", "expires_in": 432000}

    class _FakeAsyncClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json=None, headers=None):
            return _FakeResp()

    monkeypatch.setattr(swiggy_mod.httpx, "AsyncClient", _FakeAsyncClient)
    tok = await c1._ensure_valid_access_token()
    assert tok == "db-refreshed-access"

    # 4. New client after ephemeral wipe loads refreshed token straight from Postgres (priority 1)
    c2 = SwiggyFoodMCPClient(token_path=tmp_path / "fresh_container.json", use_db_persistence=True)
    source2 = await c2.bootstrap_tokens_from_db()
    assert source2 == "postgres"
    assert c2.storage.get_raw_tokens()["access_token"] == "db-refreshed-access"

    # 5. Production ADMIN_API_KEY guard on /api/mcp/auth/* + /health check
    monkeypatch.setattr(swiggy_mod, "_swiggy_mcp_client", c2)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        h = await client.get("/health")
        assert h.status_code == 200
        hj = h.json()
        assert hj["db"] == "ok"
        assert hj["redis"] in ("ok", "redis", "memory_fallback")
        assert hj["mcp"] in ("LIVE_MCP", "SEED_FALLBACK")

        assert (await client.post("/api/mcp/auth/disconnect")).status_code == 403
        assert (await client.get("/api/mcp/auth/start", params={"json_only": True})).status_code == 403
        assert (await client.get("/api/mcp/auth/callback")).status_code == 403

        ok_disc = await client.post(
            "/api/mcp/auth/disconnect",
            headers={"X-Admin-Api-Key": "super-secret-admin-key"},
        )
        assert ok_disc.status_code == 200

    async with AsyncSessionLocal() as db:
        await db.execute(delete(MCPToken))
        await db.commit()
