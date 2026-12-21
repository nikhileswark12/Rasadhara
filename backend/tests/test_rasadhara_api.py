import asyncio

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.core.database import AsyncSessionLocal
from app.main import app
import app.modules.mcp_client.swiggy_mcp as swiggy_mod
import app.modules.mcp_client.provider as provider_mod
from app.core.cache import cache_service
from app.modules.mcp_client.provider import LiveSwiggyMCPProvider
from app.modules.mcp_client.swiggy_mcp import SwiggyFoodMCPClient
from app.seed import seed_database


@pytest.fixture(autouse=True)
def _isolate_live_token_during_tests(tmp_path, monkeypatch):
    """Prevent pytest runs from consuming live Swiggy MCP rate limits or altering user tokens."""
    provider_mod._live_provider_cache.clear()
    cache_service._memory.clear()
    isolated = SwiggyFoodMCPClient(token_path=tmp_path / "test_rasadhara_token.json")
    monkeypatch.setattr(swiggy_mod, "_swiggy_mcp_client", isolated)
    yield
    provider_mod._live_provider_cache.clear()
    cache_service._memory.clear()
    monkeypatch.setattr(swiggy_mod, "_swiggy_mcp_client", None)


async def _reset_seed():
    async with AsyncSessionLocal() as session:
        await session.execute(
            text(
                "TRUNCATE TABLE batch_audit_logs, pickup_tokens, order_items, pod_orders, city_run_batches, campus_pods RESTART IDENTITY CASCADE"
            )
        )
        await session.commit()
        await seed_database(session)


@pytest.mark.asyncio
async def test_health_and_seeded_batches():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/health")
        assert res.status_code == 200
        assert res.json()["tagline"] == "har boond me ek kahani"

        pods_res = await client.get("/api/pods")
        assert pods_res.status_code == 200
        assert len(pods_res.json()) == 4

        batches_res = await client.get("/api/batches", params={"pod_code": "TAGORE_SHASTRI"})
        assert batches_res.status_code == 200
        kareem = next(b for b in batches_res.json() if "Kareem" in b["restaurant_name"])
        assert kareem["current_orders"] == 14
        assert kareem["solo_fee_inr"] == 85
        assert kareem["pooled_fee_inr"] == 20

        detail = (await client.get(f"/api/batches/{kareem['id']}")).json()
        names = {o["student_name"] for o in detail["orders"]}
        assert {"Aarav", "Rohan", "Sneha", "Dev"}.issubset(names)
        assert "#PU-TAG-08" in {t["token_code"] for t in detail["pickup_tokens"]}


@pytest.mark.asyncio
async def test_live_mcp_handshake_probe_and_fallback(tmp_path):
    """Verify LiveSwiggyMCPProvider safely falls back on HTTP 401 without credentials."""
    empty_client = SwiggyFoodMCPClient(token_path=tmp_path / "empty.json")
    provider = LiveSwiggyMCPProvider(
        mcp_url="https://mcp.swiggy.com/food",
        mcp_token="",
        mcp_client=empty_client,
    )
    restaurants, disc_trace = await provider.discover_restaurants(area="Parul University, Waghodia")
    assert len(restaurants) == 5
    assert disc_trace.layer == "SWIGGY_MCP"
    assert "401" in disc_trace.status or "FALLBACK_AFTER_MCP_ERR" in disc_trace.status

    menu, menu_trace = await provider.get_menu("swiggy-vdr-kareems-01")
    assert menu is not None
    assert "401" in menu_trace.status or "FALLBACK_AFTER_MCP_ERR" in menu_trace.status

    cart, cart_trace = await provider.create_base_cart(
        "swiggy-vdr-kareems-01",
        [{"mcp_item_id": "KB-CHK-DUM-01", "quantity": 1, "unit_price_inr": 149}],
        "TAGORE_SHASTRI",
    )
    assert cart["mcp_cart_ref"].startswith("SWG-MCP-")
    assert "401" in cart_trace.status or "FALLBACK_AFTER_MCP_ERR" in cart_trace.status


@pytest.mark.asyncio
async def test_ai_discover_trace_clarity_and_python_splits():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/ai/discover",
            json={
                "prompt": "Find high-protein non-veg bowls or biryani under ₹180 for 3 roommates",
                "pod_code": "TAGORE_SHASTRI",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["filters"]["group_size"] == 3
        assert data["filters"]["max_budget_per_person_inr"] == 180
        layers = {t["layer"] for t in data["mcp_traces"]}
        assert layers == {"SWIGGY_MCP", "RASADHARA_ENGINE"}
        rec = data["recommendations"][0]
        assert rec["total_per_person_inr"] == rec["item"]["unit_price_inr"] + rec["delivery_share_per_person_inr"]
        assert rec["savings_per_person_inr"] == rec["solo_fee_inr"] - rec["delivery_share_per_person_inr"]


@pytest.mark.asyncio
async def test_concurrency_tier_drop_all_fallbacks_and_pin_verification():
    await _reset_seed()
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            batches = (await client.get("/api/batches")).json()
            kareem = next(b for b in batches if "Kareem" in b["restaurant_name"])
            himalayan = next(b for b in batches if "Himalayan" in b["restaurant_name"])
            ratan = next(b for b in batches if b["pod_code"] == "RATAN_DHYAN")

            # 1. Fire 6 concurrent neighbor orders (14 -> 20) to verify FOR UPDATE row-locking + Rs 20 -> Rs 15 tier drop
            results = await asyncio.gather(
                *[client.post(f"/api/batches/{kareem['id']}/simulate-neighbor") for _ in range(6)]
            )
            assert all(r.status_code == 200 for r in results)

            kareem_after = (await client.get(f"/api/batches/{kareem['id']}")).json()["batch"]
            assert kareem_after["current_orders"] == 20
            assert kareem_after["pooled_fee_inr"] == 15

            # 2. Test all 3 under-fill fallback strategies: EXTEND_10M, MERGE_POD, CANCEL_REFUND
            ext_res = await client.post(
                f"/api/batches/{himalayan['id']}/fallback",
                json={"strategy": "EXTEND_10M"},
            )
            assert ext_res.status_code == 200
            assert ext_res.json()["batch"]["status"] == "EXTENDED"

            merge_res = await client.post(
                f"/api/batches/{himalayan['id']}/fallback",
                json={"strategy": "MERGE_POD"},
            )
            assert merge_res.status_code == 200
            assert merge_res.json()["batch"]["status"] == "MERGED"

            cancel_res = await client.post(
                f"/api/batches/{ratan['id']}/fallback",
                json={"strategy": "CANCEL_REFUND"},
            )
            assert cancel_res.status_code == 200
            assert cancel_res.json()["batch"]["status"] == "CANCELLED"

            # 3. Verify pickup by 4-digit PIN alone (4829 for #PU-TAG-08) and confirm Screen 4 endpoint updates
            verify_res = await client.post("/api/pickup/verify", json={"handover_pin": "4829"})
            assert verify_res.status_code == 200
            vdata = verify_res.json()
            assert vdata["verified"] is True
            assert vdata["token"]["token_code"] == "#PU-TAG-08"
            assert vdata["token"]["collected_at"] is not None

            pickup_screen = (await client.get(f"/api/pickup/{kareem['id']}")).json()
            pu_tag_08 = next(t for t in pickup_screen["tokens"] if t["token_code"] == "#PU-TAG-08")
            assert pu_tag_08["collected_at"] is not None
    finally:
        await _reset_seed()
