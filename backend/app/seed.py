import hashlib
from datetime import datetime, timedelta, timezone
from typing import Dict, List

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.domain import (
    AuditLayer,
    BatchAuditLog,
    BatchStatus,
    CampusPod,
    CityRunBatch,
    CrateType,
    DietaryTag,
    OrderItem,
    PaymentStatus,
    PickupStatus,
    PickupToken,
    PodOrder,
)
from app.modules.mcp_client.catalog import VADODARA_RESTAURANTS


def _qr_hash(token_code: str, batch_id: int) -> str:
    return hashlib.sha256(f"rasadhara:{batch_id}:{token_code}".encode()).hexdigest()[:24]


def _crate_type_for_tag(tag: DietaryTag) -> CrateType:
    if tag in (DietaryTag.PURE_VEG, DietaryTag.JAIN):
        return CrateType.PURE_VEG_JAIN
    return CrateType.NON_VEG_HALAL


def _crate_for_tag(tag: DietaryTag) -> str:
    if tag in (DietaryTag.PURE_VEG, DietaryTag.JAIN):
        return "Crate A • Pure Veg & Jain Segregated"
    if tag == DietaryTag.HALAL:
        return "Crate B • Non-Veg (Halal) Segregated"
    if tag == DietaryTag.NORTH_EAST:
        return "Crate C • North-East Thermal Insulated"
    return "Crate B • Non-Veg Segregated"


async def seed_database(session: AsyncSession) -> Dict[str, int]:
    """Idempotently seed Parul University pods, Vadodara batches, roommate orders, and pickup tokens."""
    existing_pod = (await session.execute(select(CampusPod).limit(1))).scalar_one_or_none()
    if existing_pod is not None:
        return {"seeded": 0, "message": 1}

    now = datetime.now(timezone.utc)

    pods_data = [
        CampusPod(
            code="TAGORE_SHASTRI",
            name="Boys' Cluster: Tagore & Shastri Bhawan",
            short_name="Tagore & Shastri",
            zone="North Hostel Campus",
            drop_landmark="Tagore Bhawan Central Gazebo",
            hostels_summary="Tagore Bhawan • Shastri Bhawan",
        ),
        CampusPod(
            code="TERESA_SAROJINI",
            name="Girls' Cluster: Teresa & Sarojini Bhawan",
            short_name="Teresa & Sarojini",
            zone="East Hostel Campus",
            drop_landmark="Mother Teresa Bhawan Gate 2",
            hostels_summary="Teresa Bhawan • Sarojini Bhawan",
        ),
        CampusPod(
            code="RATAN_DHYAN",
            name="Medical & Intl Cluster: Ratan Tata & Dhyan Bhawan",
            short_name="Ratan Tata & Dhyan",
            zone="Medical & International Block",
            drop_landmark="Ratan Tata Bhawan Atrium",
            hostels_summary="Ratan Tata • Dhyan Bhawan",
        ),
        CampusPod(
            code="WAGHODIA_PG",
            name="Waghodia PG Gate Pod",
            short_name="Waghodia PG Gate",
            zone="Campus Main Gate Corridor",
            drop_landmark="Parul Main Gate Guard Booth B",
            hostels_summary="Off-Campus PGs • Limda Road",
        ),
    ]
    session.add_all(pods_data)
    await session.flush()

    pod_by_code = {p.code: p for p in pods_data}
    rest_by_id = {r["restaurant_id"]: r for r in VADODARA_RESTAURANTS}

    def make_batch(
        pod_code: str,
        rest_id: str,
        run_slot: str,
        cutoff_mins: int,
        eta_mins: int,
        current_orders: int,
        status: BatchStatus,
    ) -> CityRunBatch:
        r = rest_by_id[rest_id]
        pooled_fee = 15 if current_orders >= 20 else 20
        return CityRunBatch(
            pod_id=pod_by_code[pod_code].id,
            run_slot=run_slot,
            cutoff_at=now + timedelta(minutes=cutoff_mins),
            eta_at=now + timedelta(minutes=eta_mins),
            restaurant_id=r["restaurant_id"],
            restaurant_name=r["restaurant_name"],
            restaurant_area=r["restaurant_area"],
            distance_km=r["distance_km"],
            cuisine_tags=r["cuisine_tags"],
            min_orders=12,
            target_orders=20,
            max_capacity=25,
            current_orders=current_orders,
            solo_fee_inr=85,
            pooled_fee_inr=pooled_fee,
            status=status,
            rider_stage=2 if status == BatchStatus.DISPATCHED else 0,
            mcp_cart_ref=f"SWG-MCP-{pod_code[:3]}-{rest_id[-2:]}",
        )

    batches = [
        # Primary showcase batch: Tagore & Shastri 7:30 PM Dinner Run at 14/20 orders
        make_batch("TAGORE_SHASTRI", "swiggy-vdr-kareems-01", "7:30 PM Dinner Run", 18, 52, 14, BatchStatus.OPEN),
        # Under-filled late-night batch for Tagore & Shastri (9/20) to demonstrate fallback
        make_batch("TAGORE_SHASTRI", "swiggy-vdr-himalayan-03", "10:30 PM Late-Night Run", 42, 78, 9, BatchStatus.OPEN),
        # High-protein batch near target
        make_batch("TAGORE_SHASTRI", "swiggy-vdr-cafefit-04", "7:30 PM Dinner Run", 24, 58, 16, BatchStatus.OPEN),
        # Girls' Cluster Jain & Thali batch
        make_batch("TERESA_SAROJINI", "swiggy-vdr-rajthali-02", "7:30 PM Dinner Run", 21, 55, 18, BatchStatus.OPEN),
        # Medical & Intl Cluster Late-Night Pizza batch (under-fill 8/20)
        make_batch("RATAN_DHYAN", "swiggy-vdr-pizzadhaba-05", "10:30 PM Late-Night Run", 39, 70, 8, BatchStatus.OPEN),
        # Waghodia PG Gate reached 21/25 -> dropped fee to Rs 15 & locked/dispatched
        make_batch("WAGHODIA_PG", "swiggy-vdr-pizzadhaba-05", "7:30 PM Dinner Run", -5, 18, 21, BatchStatus.DISPATCHED),
    ]
    session.add_all(batches)
    await session.flush()

    kareem_batch = batches[0]
    himalayan_batch = batches[1]
    cafefit_batch = batches[2]
    rajthali_batch = batches[3]
    ratan_pizza_batch = batches[4]
    waghodia_batch = batches[5]

    # Seed the 14 orders in kareem_batch (first 4 are the signature roommates: Aarav, Rohan, Sneha, Dev)
    roommate_specs = [
        ("Aarav", "Tagore B-204", "KB-CHK-DUM-01", "Murgh Dum Biryani (Single Bowl + Raita)", 149, DietaryTag.HALAL, PaymentStatus.PAID, "#PU-TAG-08", "4829"),
        ("Rohan", "Tagore B-204", "KB-MTN-TIK-02", "Charcoal Chicken Tikka Roll + Mint Chutney", 135, DietaryTag.HALAL, PaymentStatus.UPI_SENT, "#PU-TAG-09", "7314"),
        ("Sneha", "Shastri A-112", "KB-PAN-DUM-03", "Subz & Paneer Dum Biryani", 139, DietaryTag.PURE_VEG, PaymentStatus.PAID, "#PU-TAG-10", "2951"),
        ("Dev", "Tagore B-206", "KB-CHK-DUM-01", "Murgh Dum Biryani (Single Bowl + Raita)", 149, DietaryTag.HALAL, PaymentStatus.PENDING, "#PU-TAG-11", "6104"),
    ]
    neighbor_names = [
        ("Kabir", "Tagore C-301"),
        ("Vivaan", "Shastri B-108"),
        ("Ishaan", "Tagore A-115"),
        ("Meera", "Shastri C-210"),
        ("Ananya", "Tagore B-312"),
        ("Zoya", "Shastri A-204"),
        ("Siddharth", "Tagore C-118"),
        ("Pranav", "Shastri B-305"),
        ("Nikhil", "Tagore A-402"),
        ("Tanvi", "Shastri C-119"),
    ]

    # Track used crate slots per (batch_id, crate_type) so #PU-TAG-08 owns Slot #04 cleanly
    used_slots: Dict[tuple, set] = {}

    def _alloc_slot(batch_id: int, ctype: CrateType, preferred: int | None = None) -> int:
        key = (batch_id, ctype)
        taken = used_slots.setdefault(key, {4} if batch_id == kareem_batch.id and ctype == CrateType.NON_VEG_HALAL else set())
        if preferred is not None:
            taken.add(preferred)
            return preferred
        candidate = 1
        while candidate in taken:
            candidate += 1
        taken.add(candidate)
        return candidate

    all_orders_created: List[PodOrder] = []
    for idx, (name, room, item_id, item_name, price, tag, pay_status, token_code, pin) in enumerate(roommate_specs, start=1):
        ctype = _crate_type_for_tag(tag)
        slot_num = _alloc_slot(kareem_batch.id, ctype, preferred=4 if token_code == "#PU-TAG-08" else None)
        order = PodOrder(
            batch_id=kareem_batch.id,
            student_name=name,
            bhawan_room=room,
            food_subtotal_inr=price,
            delivery_share_inr=kareem_batch.pooled_fee_inr,
            student_rewards_applied=False,
            payment_status=pay_status,
            upi_ref=f"UPI-TAG-{100 + idx}" if pay_status != PaymentStatus.PENDING else None,
            mcp_order_ref=f"SWG-ORD-TAG-{100 + idx}",
        )
        session.add(order)
        await session.flush()
        session.add(
            OrderItem(
                pod_order_id=order.id,
                mcp_item_id=item_id,
                item_name=item_name,
                quantity=1,
                unit_price_inr=price,
                dietary_tag=tag,
            )
        )
        session.add(
            PickupToken(
                batch_id=kareem_batch.id,
                pod_order_id=order.id,
                token_code=token_code,
                qr_hash=_qr_hash(token_code, kareem_batch.id),
                handover_pin=pin,
                crate_label=_crate_for_tag(tag),
                crate_type=ctype,
                slot_number=slot_num,
                status=PickupStatus.LOADED,
            )
        )
        all_orders_created.append(order)

    for idx, (name, room) in enumerate(neighbor_names, start=1):
        is_veg = idx % 3 == 0
        item_id = "KB-PAN-DUM-03" if is_veg else "KB-CHK-DUM-01"
        item_name = "Subz & Paneer Dum Biryani" if is_veg else "Murgh Dum Biryani (Single Bowl + Raita)"
        price = 139 if is_veg else 149
        tag = DietaryTag.PURE_VEG if is_veg else DietaryTag.HALAL
        ctype = _crate_type_for_tag(tag)
        slot_num = _alloc_slot(kareem_batch.id, ctype)
        token_code = f"#PU-TAG-{11 + idx:02d}"
        pin = f"{(3400 + idx * 137) % 9000 + 1000}"
        order = PodOrder(
            batch_id=kareem_batch.id,
            student_name=name,
            bhawan_room=room,
            food_subtotal_inr=price,
            delivery_share_inr=kareem_batch.pooled_fee_inr,
            student_rewards_applied=False,
            payment_status=PaymentStatus.PAID,
            upi_ref=f"UPI-TAG-{200 + idx}",
            mcp_order_ref=f"SWG-ORD-TAG-{200 + idx}",
        )
        session.add(order)
        await session.flush()
        session.add(
            OrderItem(
                pod_order_id=order.id,
                mcp_item_id=item_id,
                item_name=item_name,
                quantity=1,
                unit_price_inr=price,
                dietary_tag=tag,
            )
        )
        session.add(
            PickupToken(
                batch_id=kareem_batch.id,
                pod_order_id=order.id,
                token_code=token_code,
                qr_hash=_qr_hash(token_code, kareem_batch.id),
                handover_pin=pin,
                crate_label=_crate_for_tag(tag),
                crate_type=ctype,
                slot_number=slot_num,
                status=PickupStatus.LOADED,
            )
        )

    # Seed representative orders in the other batches so pod cart & ops table are rich
    secondary_seeds = [
        (himalayan_batch, "Tenzin", "Tagore C-208", "HM-CHK-THK-01", "Darjeeling Chicken Thukpa Noodle Bowl", 139, DietaryTag.NORTH_EAST, "#PU-HIM-01", "5120"),
        (himalayan_batch, "Lobsang", "Shastri B-211", "HM-STM-MOMO-02", "Steamed Pork & Bamboo Shoot Momos (8 pcs)", 129, DietaryTag.NORTH_EAST, "#PU-HIM-02", "8492"),
        (cafefit_batch, "Arjun", "Tagore A-304", "CF-PER-CHK-01", "Peri-Peri Grilled Chicken & Quinoa Bowl (42g Protein)", 159, DietaryTag.NON_VEG, "#PU-FIT-01", "1943"),
        (rajthali_batch, "Diya", "Teresa B-105", "RT-JAIN-THL-01", "Sattvik Jain Mini Thali (Dal Baati + Churma)", 145, DietaryTag.JAIN, "#PU-TER-01", "6632"),
        (ratan_pizza_batch, "Karan", "Ratan Tata C-102", "PD-CHK-PAS-03", "Smoky Chicken Alfredo Penne + Garlic Bread", 159, DietaryTag.NON_VEG, "#PU-RAT-01", "7741"),
        (waghodia_batch, "Neha", "Limda PG #14", "PD-TND-PIZ-01", "Tandoori Paneer Personal 8\" Thin Crust Pizza", 149, DietaryTag.PURE_VEG, "#PU-WAG-01", "9025"),
    ]
    for idx, (b, name, room, item_id, item_name, price, tag, token_code, pin) in enumerate(secondary_seeds, start=1):
        ctype = _crate_type_for_tag(tag)
        slot_num = _alloc_slot(b.id, ctype)
        order = PodOrder(
            batch_id=b.id,
            student_name=name,
            bhawan_room=room,
            food_subtotal_inr=price,
            delivery_share_inr=b.pooled_fee_inr,
            student_rewards_applied=False,
            payment_status=PaymentStatus.PAID,
            upi_ref=f"UPI-SEC-{idx}",
            mcp_order_ref=f"SWG-ORD-SEC-{idx}",
        )
        session.add(order)
        await session.flush()
        session.add(
            OrderItem(
                pod_order_id=order.id,
                mcp_item_id=item_id,
                item_name=item_name,
                quantity=1,
                unit_price_inr=price,
                dietary_tag=tag,
            )
        )
        session.add(
            PickupToken(
                batch_id=b.id,
                pod_order_id=order.id,
                token_code=token_code,
                qr_hash=_qr_hash(token_code, b.id),
                handover_pin=pin,
                crate_label=_crate_for_tag(tag),
                crate_type=ctype,
                slot_number=slot_num,
                status=PickupStatus.LOADED,
            )
        )

    # Seed initial architectural boundary audit logs
    session.add_all(
        [
            BatchAuditLog(
                batch_id=kareem_batch.id,
                layer=AuditLayer.SWIGGY_MCP,
                action="swiggy_mcp.discover_restaurants",
                summary="Retrieved Vadodara/Alkapuri menu & base cart for Kareem's Biryani House (14.5 km).",
                payload_json={
                    "provider": "VadodaraSeedProvider",
                    "restaurant_id": kareem_batch.restaurant_id,
                    "mcp_cart_ref": kareem_batch.mcp_cart_ref,
                },
            ),
            BatchAuditLog(
                batch_id=kareem_batch.id,
                layer=AuditLayer.RASADHARA_ENGINE,
                action="rasadhara.batch_initialized",
                summary="7:30 PM Dinner Run opened for Tagore & Shastri Bhawan (14/20 orders, ₹20 pooled fee).",
                payload_json={
                    "pod_code": "TAGORE_SHASTRI",
                    "current_orders": 14,
                    "pooled_fee_inr": 20,
                    "solo_fee_inr": 85,
                },
            ),
            BatchAuditLog(
                batch_id=waghodia_batch.id,
                layer=AuditLayer.RASADHARA_ENGINE,
                action="rasadhara.tier_unlock_20",
                summary="Waghodia PG Gate unlocked ₹15 ultra-saver delivery tier at 21 orders & dispatched.",
                payload_json={
                    "pod_code": "WAGHODIA_PG",
                    "current_orders": 21,
                    "pooled_fee_inr": 15,
                },
            ),
        ]
    )

    await session.commit()
    return {"seeded": 1, "batches": len(batches), "pods": len(pods_data)}


if __name__ == "__main__":
    import asyncio
    from app.core.database import AsyncSessionLocal

    async def _run_seed() -> None:
        async with AsyncSessionLocal() as session:
            result = await seed_database(session)
            print("Seed result:", result)

    asyncio.run(_run_seed())
