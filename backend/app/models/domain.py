import enum
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class BatchStatus(str, enum.Enum):
    OPEN = "OPEN"
    LOCKED = "LOCKED"
    EXTENDED = "EXTENDED"
    MERGED = "MERGED"
    PREPARING = "PREPARING"
    DISPATCHED = "DISPATCHED"
    AT_POD = "AT_POD"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class DietaryTag(str, enum.Enum):
    PURE_VEG = "PURE_VEG"
    JAIN = "JAIN"
    NON_VEG = "NON_VEG"
    HALAL = "HALAL"
    NORTH_EAST = "NORTH_EAST"


class PaymentStatus(str, enum.Enum):
    PENDING = "PENDING"
    UPI_SENT = "UPI_SENT"
    PAID = "PAID"
    REFUNDED = "REFUNDED"


class AuditLayer(str, enum.Enum):
    SWIGGY_MCP = "SWIGGY_MCP"
    RASADHARA_ENGINE = "RASADHARA_ENGINE"


class CrateType(str, enum.Enum):
    PURE_VEG_JAIN = "PURE_VEG_JAIN"
    NON_VEG_HALAL = "NON_VEG_HALAL"


class PickupStatus(str, enum.Enum):
    LOADED = "LOADED"
    COLLECTED = "COLLECTED"


class CampusPod(Base):
    """Parul University hostel / PG drop cluster."""

    __tablename__ = "campus_pods"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(48), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    short_name: Mapped[str] = mapped_column(String(80), nullable=False)
    zone: Mapped[str] = mapped_column(String(120), nullable=False)
    drop_landmark: Mapped[str] = mapped_column(String(200), nullable=False)
    hostels_summary: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    batches: Mapped[List["CityRunBatch"]] = relationship(back_populates="pod", cascade="all, delete-orphan")


class CityRunBatch(Base):
    """Scheduled campus food run aggregating student orders for a single restaurant."""

    __tablename__ = "city_run_batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pod_id: Mapped[int] = mapped_column(ForeignKey("campus_pods.id", ondelete="CASCADE"), nullable=False, index=True)
    run_slot: Mapped[str] = mapped_column(String(64), nullable=False)
    cutoff_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    eta_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    restaurant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    restaurant_name: Mapped[str] = mapped_column(String(160), nullable=False)
    restaurant_area: Mapped[str] = mapped_column(String(120), nullable=False)
    distance_km: Mapped[float] = mapped_column(Float, nullable=False)
    cuisine_tags: Mapped[List[str]] = mapped_column(JSON, default=list, nullable=False)

    min_orders: Mapped[int] = mapped_column(Integer, default=12, nullable=False)
    target_orders: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    max_capacity: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    current_orders: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    solo_fee_inr: Mapped[int] = mapped_column(Integer, default=85, nullable=False)
    pooled_fee_inr: Mapped[int] = mapped_column(Integer, default=20, nullable=False)

    status: Mapped[BatchStatus] = mapped_column(
        SAEnum(BatchStatus, name="batch_status_enum"),
        default=BatchStatus.OPEN,
        nullable=False,
        index=True,
    )
    rider_stage: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    merged_into_batch_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("city_run_batches.id", ondelete="SET NULL"),
        nullable=True,
    )
    fallback_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    mcp_cart_ref: Mapped[Optional[str]] = mapped_column(String(96), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    pod: Mapped["CampusPod"] = relationship(back_populates="batches")
    orders: Mapped[List["PodOrder"]] = relationship(back_populates="batch", cascade="all, delete-orphan")
    pickup_tokens: Mapped[List["PickupToken"]] = relationship(back_populates="batch", cascade="all, delete-orphan")
    audit_logs: Mapped[List["BatchAuditLog"]] = relationship(back_populates="batch", cascade="all, delete-orphan")


class PodOrder(Base):
    """Individual student's order within a City-Run batch."""

    __tablename__ = "pod_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("city_run_batches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    student_name: Mapped[str] = mapped_column(String(120), nullable=False)
    bhawan_room: Mapped[str] = mapped_column(String(120), nullable=False)
    food_subtotal_inr: Mapped[int] = mapped_column(Integer, nullable=False)
    delivery_share_inr: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    student_rewards_applied: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    payment_status: Mapped[PaymentStatus] = mapped_column(
        SAEnum(PaymentStatus, name="payment_status_enum"),
        default=PaymentStatus.PENDING,
        nullable=False,
    )
    upi_ref: Mapped[Optional[str]] = mapped_column(String(96), nullable=True)
    mcp_order_ref: Mapped[Optional[str]] = mapped_column(String(96), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    batch: Mapped["CityRunBatch"] = relationship(back_populates="orders")
    items: Mapped[List["OrderItem"]] = relationship(back_populates="pod_order", cascade="all, delete-orphan")
    pickup_token: Mapped[Optional["PickupToken"]] = relationship(
        back_populates="pod_order", uselist=False, cascade="all, delete-orphan"
    )


class OrderItem(Base):
    """Individual menu item attached to a student's PodOrder."""

    __tablename__ = "order_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pod_order_id: Mapped[int] = mapped_column(
        ForeignKey("pod_orders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    mcp_item_id: Mapped[str] = mapped_column(String(64), nullable=False)
    item_name: Mapped[str] = mapped_column(String(180), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    unit_price_inr: Mapped[int] = mapped_column(Integer, nullable=False)
    dietary_tag: Mapped[DietaryTag] = mapped_column(
        SAEnum(DietaryTag, name="dietary_tag_enum"),
        default=DietaryTag.PURE_VEG,
        nullable=False,
    )
    notes: Mapped[Optional[str]] = mapped_column(String(240), nullable=True)

    pod_order: Mapped["PodOrder"] = relationship(back_populates="items")


class PickupToken(Base):
    """Segregated thermal crate pickup QR token & 4-digit handover PIN."""

    __tablename__ = "pickup_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("city_run_batches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pod_order_id: Mapped[int] = mapped_column(
        ForeignKey("pod_orders.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    token_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    qr_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    handover_pin: Mapped[str] = mapped_column(String(8), nullable=False)
    crate_label: Mapped[str] = mapped_column(String(120), nullable=False)
    crate_type: Mapped[CrateType] = mapped_column(
        SAEnum(CrateType, name="crate_type_enum"),
        default=CrateType.NON_VEG_HALAL,
        nullable=False,
    )
    slot_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[PickupStatus] = mapped_column(
        SAEnum(PickupStatus, name="pickup_status_enum"),
        default=PickupStatus.LOADED,
        nullable=False,
    )
    collected_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    batch: Mapped["CityRunBatch"] = relationship(back_populates="pickup_tokens")
    pod_order: Mapped["PodOrder"] = relationship(back_populates="pickup_token")


class BatchAuditLog(Base):
    """Append-only architectural boundary trace (SWIGGY_MCP vs RASADHARA_ENGINE)."""

    __tablename__ = "batch_audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("city_run_batches.id", ondelete="CASCADE"), nullable=True, index=True
    )
    layer: Mapped[AuditLayer] = mapped_column(
        SAEnum(AuditLayer, name="audit_layer_enum"),
        nullable=False,
        index=True,
    )
    action: Mapped[str] = mapped_column(String(120), nullable=False)
    summary: Mapped[str] = mapped_column(String(280), nullable=False)
    payload_json: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    batch: Mapped[Optional["CityRunBatch"]] = relationship(back_populates="audit_logs")


class MCPToken(Base):
    """Persisted OAuth tokens for Swiggy Food MCP across ephemeral cloud deploys."""

    __tablename__ = "mcp_tokens"

    provider: Mapped[str] = mapped_column(String(64), primary_key=True)
    token_json: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
