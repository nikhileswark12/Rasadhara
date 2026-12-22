import asyncio
import json
import logging
import math
import re
import time
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple

import httpx

try:
    from mcp import ClientSession
    from mcp.client.auth import OAuthClientProvider, TokenStorage
    from mcp.client.auth.exceptions import OAuthFlowError, OAuthTokenError
    from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client
    from mcp.shared.auth import (
        AuthorizationCodeResult,
        OAuthClientInformationFull,
        OAuthClientMetadata,
        OAuthToken,
    )
    from mcp.types import CallToolResult

    MCP_SDK_AVAILABLE = True
    _MCP_IMPORT_ERROR: Optional[str] = None
except ImportError as exc:  # pragma: no cover - fault-tolerant boot fallback
    MCP_SDK_AVAILABLE = False
    _MCP_IMPORT_ERROR = str(exc)
    ClientSession = Any  # type: ignore[misc, assignment]
    OAuthClientProvider = None  # type: ignore[misc, assignment]
    TokenStorage = object  # type: ignore[misc, assignment]
    OAuthFlowError = RuntimeError  # type: ignore[misc, assignment]
    OAuthTokenError = RuntimeError  # type: ignore[misc, assignment]
    create_mcp_http_client = None  # type: ignore[misc, assignment]
    streamable_http_client = None  # type: ignore[misc, assignment]
    AuthorizationCodeResult = Any  # type: ignore[misc, assignment]
    OAuthClientInformationFull = Any  # type: ignore[misc, assignment]
    OAuthClientMetadata = Any  # type: ignore[misc, assignment]
    OAuthToken = Any  # type: ignore[misc, assignment]
    CallToolResult = Any  # type: ignore[misc, assignment]

from app.core.cache import cache_service
from app.core.config import get_settings

logger = logging.getLogger(__name__)

# Alias requested by spec for readability across mcp 1.x / 2.x
streamablehttp_client = streamable_http_client

MCP_CACHE_PREFIX = "rasadhara:v1:mcp:"
MCP_TOOLS_CACHE_KEY = "rasadhara:v1:mcp:tools"
MCP_ADDRESSES_CACHE_KEY = "rasadhara:v1:mcp:addresses"
MCP_TOOLS_TTL_SECONDS = 3600
MCP_ADDRESSES_TTL_SECONDS = 1800
DEFAULT_COOLDOWN_SECONDS = 60
SWIGGY_REFRESH_URL = "https://mcp.swiggy.com/auth/token"

BACKEND_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_TOKEN_FILE = BACKEND_ROOT / ".swiggy_mcp_token.json"
DEFAULT_REDIRECT_URI = "http://127.0.0.1:8000/api/mcp/auth/callback"
DEFAULT_FRONTEND_URL = "http://localhost:5173/"

# Safety Guardrail: mutating / checkout tools are never invoked on live Swiggy MCP
BLOCKED_ORDER_TOOLS = frozenset(
    {
        "place_food_order",
        "confirm_order",
        "checkout",
        "create_order",
        "pay_order",
    }
)


async def _select_mcp_scopes(offered: List[str]) -> List[str]:
    if not offered:
        return ["mcp:tools"]
    preferred = [s for s in offered if s in ("mcp:tools", "mcp:resources")]
    return preferred or [offered[0]]


def _normalize_store_payload(raw_data: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize either {tokens, client_info, metadata} or flat {access_token, ...} into canonical store dict."""
    if not isinstance(raw_data, dict):
        return {}
    if isinstance(raw_data.get("tokens"), dict):
        store = dict(raw_data)
    elif raw_data.get("access_token"):
        store = {"tokens": dict(raw_data)}
    else:
        store = dict(raw_data)
    tokens = store.get("tokens")
    if isinstance(tokens, dict):
        if not store.get("token_obtained_at"):
            store["token_obtained_at"] = time.time()
        if not tokens.get("expires_at") and isinstance(tokens.get("expires_in"), (int, float)):
            tokens["expires_at"] = float(store["token_obtained_at"]) + float(tokens["expires_in"])
    return store


class FileTokenStorage(TokenStorage):
    """Persists OAuth 2.1 tokens, DCR client info, and discovered Swiggy MCP metadata locally + in memory."""

    def __init__(self, path: Path = DEFAULT_TOKEN_FILE) -> None:
        self.path = path
        self._mem_cache: Optional[Dict[str, Any]] = None

    def _read_store(self) -> Dict[str, Any]:
        if self._mem_cache is not None:
            return dict(self._mem_cache)
        if not self.path.exists():
            return {}
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                self._mem_cache = data
                return dict(data)
        except Exception:
            pass
        return {}

    def _write_store(self, data: Dict[str, Any]) -> None:
        self._mem_cache = dict(data)
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
            tmp.replace(self.path)
        except OSError:
            pass

    def load_store_dict(self, raw_data: Dict[str, Any], write_disk: bool = False) -> Dict[str, Any]:
        normalized = _normalize_store_payload(raw_data)
        self._mem_cache = dict(normalized)
        if write_disk:
            self._write_store(normalized)
        return normalized

    async def get_tokens(self) -> Optional[Any]:
        raw = self._read_store().get("tokens")
        if not raw or not MCP_SDK_AVAILABLE:
            return None
        try:
            return OAuthToken.model_validate(raw)
        except Exception:
            return None

    async def set_tokens(self, tokens: Any) -> None:
        data = self._read_store()
        tok_dict = tokens.model_dump(mode="json") if hasattr(tokens, "model_dump") else dict(tokens)
        now = time.time()
        data["token_obtained_at"] = now
        if isinstance(tok_dict.get("expires_in"), (int, float)) and not tok_dict.get("expires_at"):
            tok_dict["expires_at"] = now + float(tok_dict["expires_in"])
        data["tokens"] = tok_dict
        self._write_store(data)

    def get_raw_tokens(self) -> Dict[str, Any]:
        raw = self._read_store().get("tokens")
        return raw if isinstance(raw, dict) else {}

    def get_token_obtained_at(self) -> float:
        store = self._read_store()
        val = store.get("token_obtained_at")
        if isinstance(val, (int, float)) and val > 0:
            return float(val)
        try:
            return float(self.path.stat().st_mtime)
        except Exception:
            return 0.0

    async def get_client_info(self) -> Optional[Any]:
        raw = self._read_store().get("client_info")
        if not raw or not MCP_SDK_AVAILABLE:
            return None
        try:
            return OAuthClientInformationFull.model_validate(raw)
        except Exception:
            return None

    async def set_client_info(self, client_info: Any) -> None:
        data = self._read_store()
        data["client_info"] = (
            client_info.model_dump(mode="json") if hasattr(client_info, "model_dump") else client_info
        )
        self._write_store(data)

    def get_metadata(self) -> Dict[str, Any]:
        return self._read_store().get("metadata", {})

    def set_metadata(self, meta: Dict[str, Any]) -> None:
        data = self._read_store()
        data["metadata"] = meta
        self._write_store(data)

    def has_tokens(self) -> bool:
        raw = self._read_store().get("tokens")
        return bool(isinstance(raw, dict) and raw.get("access_token"))

    def clear(self) -> None:
        self._mem_cache = {}
        try:
            if self.path.exists():
                self.path.unlink()
        except OSError:
            pass


@dataclass
class PendingOAuthSession:
    url_future: asyncio.Future[str]
    callback_future: asyncio.Future[AuthorizationCodeResult]
    done_future: asyncio.Future[Dict[str, Any]]
    task: Optional[asyncio.Task[Any]] = None


@dataclass
class MCPToolSpec:
    name: str
    description: str = ""
    input_schema: Dict[str, Any] = field(default_factory=dict)


def _is_auth_error(msg: str) -> bool:
    lower = msg.lower()
    return any(
        token in lower
        for token in ("http 401", "status 401", "401 unauthorized", "-32001", "invalid_token", "token expired")
    )


def _is_rate_limit_or_gateway_error(msg: str) -> bool:
    lower = msg.lower()
    return any(
        token in lower
        for token in (
            "429",
            "too many requests",
            "-32000",
            "-32603",
            "rate limit",
            "rate-limit",
            "server returned an error response",
        )
    )


def _extract_retry_after_seconds(exc: Optional[BaseException] = None, msg: str = "") -> int:
    if exc is not None:
        resp = getattr(exc, "response", None)
        if resp is not None and hasattr(resp, "headers"):
            ra = resp.headers.get("Retry-After") or resp.headers.get("retry-after")
            if ra and str(ra).strip().isdigit():
                return max(5, min(int(str(ra).strip()), 300))
        for sub in getattr(exc, "exceptions", ()) or ():
            val = _extract_retry_after_seconds(sub, "")
            if val != DEFAULT_COOLDOWN_SECONDS:
                return val
        cause = getattr(exc, "__cause__", None) or getattr(exc, "__context__", None)
        if cause is not None:
            val = _extract_retry_after_seconds(cause, "")
            if val != DEFAULT_COOLDOWN_SECONDS:
                return val
    if msg:
        m = re.search(r"retry[-\s]?after[:=\s]+(\d+)", msg, flags=re.IGNORECASE)
        if m:
            return max(5, min(int(m.group(1)), 300))
    return DEFAULT_COOLDOWN_SECONDS


def _format_exception(exc: BaseException) -> str:
    """Recursively unwrap ExceptionGroup / BaseExceptionGroup to surface actual root errors."""
    sub_exceptions = getattr(exc, "exceptions", None)
    if sub_exceptions:
        parts = [_format_exception(sub) for sub in sub_exceptions]
        return "; ".join(p for p in parts if p)
    err_data = getattr(exc, "error", None)
    if err_data is not None:
        return f"{type(exc).__name__}({err_data}): {exc}"
    return f"{type(exc).__name__}: {exc}"


def _extract_tool_payload(result: Any) -> Tuple[Optional[Any], str]:
    """Read structuredContent first, falling back to JSON inside the first content text block."""
    structured = getattr(result, "structured_content", None)
    if structured is None:
        structured = getattr(result, "structuredContent", None)
    if structured is not None:
        snippet = json.dumps(structured, ensure_ascii=False)[:400]
        return structured, snippet

    text_chunks: List[str] = []
    for block in getattr(result, "content", []) or []:
        text = getattr(block, "text", None)
        if text:
            text_chunks.append(text)

    combined = "\n".join(text_chunks).strip()
    if not combined:
        return None, ""

    # Strip optional markdown json fences before parsing
    candidate = combined
    if candidate.startswith("```"):
        lines = candidate.splitlines()
        if len(lines) >= 3:
            candidate = "\n".join(lines[1:-1]).strip()

    try:
        parsed = json.loads(candidate)
        return parsed, candidate[:400]
    except Exception:
        # Try finding embedded JSON object/array
        for start_ch, end_ch in (("{", "}"), ("[", "]")):
            i = candidate.find(start_ch)
            j = candidate.rfind(end_ch)
            if i != -1 and j > i:
                try:
                    parsed = json.loads(candidate[i : j + 1])
                    return parsed, candidate[i : j + 1][:400]
                except Exception:
                    pass
        return {"raw_text": combined}, combined[:400]


def _pick_parul_address(payload: Any) -> Tuple[Optional[str], Optional[str]]:
    """Select saved address matching Parul/Waghodia/Vadodara, else resolution.defaultAddressId or first address."""
    candidates: List[Dict[str, Any]] = []
    default_id: Optional[str] = None
    if isinstance(payload, list):
        candidates = [x for x in payload if isinstance(x, dict)]
    elif isinstance(payload, dict):
        res_block = payload.get("resolution") or (
            payload.get("data", {}).get("resolution") if isinstance(payload.get("data"), dict) else None
        )
        if isinstance(res_block, dict) and res_block.get("defaultAddressId"):
            default_id = str(res_block["defaultAddressId"])
        for key in ("addresses", "saved_addresses", "items", "results", "data"):
            val = payload.get(key)
            if isinstance(val, list):
                candidates = [x for x in val if isinstance(x, dict)]
                break
            if isinstance(val, dict) and isinstance(val.get("addresses"), list):
                candidates = [x for x in val["addresses"] if isinstance(x, dict)]
                break

    if not candidates:
        return None, default_id

    def _format(addr: Dict[str, Any]) -> Tuple[str, Optional[str]]:
        addr_id = addr.get("id") or addr.get("addressId") or addr.get("address_id")
        parts = [
            addr.get("annotation") or addr.get("label") or addr.get("tag") or "",
            addr.get("addressLine")
            or addr.get("formattedAddress")
            or addr.get("address")
            or addr.get("area")
            or addr.get("city")
            or "",
        ]
        label = " • ".join(p.strip() for p in parts if isinstance(p, str) and p.strip())
        if not label:
            label = json.dumps(addr, ensure_ascii=False)[:90]
        return label[:120], str(addr_id) if addr_id is not None else default_id

    for addr in candidates:
        blob = json.dumps(addr, ensure_ascii=False).lower()
        if any(k in blob for k in ("parul", "waghodia", "vadodara", "limda")):
            return _format(addr)

    if default_id:
        for addr in candidates:
            if str(addr.get("id") or addr.get("addressId") or "") == default_id:
                return _format(addr)

    return _format(candidates[0])


MCP_PROVIDER_DB_KEY = "swiggy_food"


class SwiggyFoodMCPClient:
    """Official Python MCP SDK client for Swiggy Food MCP over Streamable HTTP + OAuth 2.1 PKCE."""

    def __init__(
        self,
        token_path: Path = DEFAULT_TOKEN_FILE,
        use_db_persistence: Optional[bool] = None,
    ) -> None:
        self.storage = FileTokenStorage(token_path)
        self._use_db_persistence: bool = (
            (token_path == DEFAULT_TOKEN_FILE) if use_db_persistence is None else use_db_persistence
        )
        self._db_bootstrapped: bool = False
        self._pending: Optional[PendingOAuthSession] = None
        self._tools: Dict[str, MCPToolSpec] = {}
        self._active_address: Optional[str] = None
        self._active_address_id: Optional[str] = None
        self._reauth_required: bool = False
        self._last_error: Optional[str] = None
        self._cooldown_until: float = 0.0
        self._last_http_status: Optional[int] = None
        self._last_retry_after: Optional[str] = None
        self._session_lock: asyncio.Lock = asyncio.Lock()
        self._session_stack: Optional[AsyncExitStack] = None
        self._persistent_session: Optional[ClientSession] = None
        self._load_cached_metadata()

    async def _persist_store_to_db(self, db: Optional[Any] = None) -> None:
        if not self._use_db_persistence:
            return
        store = self.storage._read_store()
        if not store.get("tokens"):
            return
        try:
            from sqlalchemy import select
            from app.core.database import AsyncSessionLocal
            from app.models.domain import MCPToken

            async def _upsert(session: Any) -> None:
                row = (
                    await session.execute(select(MCPToken).where(MCPToken.provider == MCP_PROVIDER_DB_KEY))
                ).scalar_one_or_none()
                if row is None:
                    session.add(MCPToken(provider=MCP_PROVIDER_DB_KEY, token_json=store))
                else:
                    row.token_json = store
                await session.commit()

            if db is not None:
                await _upsert(db)
            else:
                async with AsyncSessionLocal() as session:
                    await _upsert(session)
        except Exception as exc:
            logger.debug("Skipping Postgres mcp_tokens upsert: %s", type(exc).__name__)

    async def _delete_store_from_db(self, db: Optional[Any] = None) -> None:
        if not self._use_db_persistence:
            return
        try:
            from sqlalchemy import delete
            from app.core.database import AsyncSessionLocal
            from app.models.domain import MCPToken

            async def _del(session: Any) -> None:
                await session.execute(delete(MCPToken).where(MCPToken.provider == MCP_PROVIDER_DB_KEY))
                await session.commit()

            if db is not None:
                await _del(db)
            else:
                async with AsyncSessionLocal() as session:
                    await _del(session)
        except Exception as exc:
            logger.debug("Skipping Postgres mcp_tokens delete: %s", type(exc).__name__)

    async def bootstrap_tokens_from_db(self, db: Optional[Any] = None) -> str:
        """Load tokens in cloud-safe priority: 1) Postgres mcp_tokens, 2) SWIGGY_MCP_TOKEN_JSON env, 3) local file."""
        self._db_bootstrapped = True
        if self._use_db_persistence:
            try:
                from sqlalchemy import select
                from app.core.database import AsyncSessionLocal
                from app.models.domain import MCPToken

                async def _fetch(session: Any) -> Optional[Dict[str, Any]]:
                    row = (
                        await session.execute(
                            select(MCPToken).where(MCPToken.provider == MCP_PROVIDER_DB_KEY)
                        )
                    ).scalar_one_or_none()
                    return row.token_json if (row and isinstance(row.token_json, dict)) else None

                if db is not None:
                    db_store = await _fetch(db)
                else:
                    async with AsyncSessionLocal() as session:
                        db_store = await _fetch(session)

                if db_store:
                    norm = _normalize_store_payload(db_store)
                    if isinstance(norm.get("tokens"), dict) and norm["tokens"].get("access_token"):
                        self.storage.load_store_dict(norm, write_disk=False)
                        self._load_cached_metadata()
                        return "postgres"
            except Exception as exc:
                logger.debug("Postgres mcp_tokens read skipped: %s", type(exc).__name__)

            env_raw = get_settings().SWIGGY_MCP_TOKEN_JSON.strip()
            if env_raw:
                try:
                    parsed = json.loads(env_raw)
                    norm = _normalize_store_payload(parsed)
                    if isinstance(norm.get("tokens"), dict) and norm["tokens"].get("access_token"):
                        self.storage.load_store_dict(norm, write_disk=False)
                        self._load_cached_metadata()
                        await self._persist_store_to_db(db=db)
                        return "env_seeded"
                except Exception as exc:
                    logger.warning("Invalid SWIGGY_MCP_TOKEN_JSON ignored (%s)", type(exc).__name__)

        if self.storage.has_tokens():
            self._load_cached_metadata()
            return "local_file"
        return "none"

    def cooldown_seconds_remaining(self) -> int:
        remaining = self._cooldown_until - time.monotonic()
        return max(0, int(math.ceil(remaining))) if remaining > 0 else 0

    def is_in_cooldown(self) -> bool:
        return self.cooldown_seconds_remaining() > 0

    def trigger_cooldown(self, seconds: Optional[int] = None) -> int:
        secs = max(5, min(int(seconds or DEFAULT_COOLDOWN_SECONDS), 300))
        self._cooldown_until = max(self._cooldown_until, time.monotonic() + secs)
        return self.cooldown_seconds_remaining()

    def record_error(self, err_msg: str, exc: Optional[BaseException] = None) -> None:
        self._last_error = err_msg
        http_status = self._last_http_status
        retry_after = self._last_retry_after
        if _is_auth_error(err_msg):
            self._reauth_required = True
            logger.warning(
                "Swiggy MCP auth error status=%s retry_after=%s",
                http_status or 401,
                retry_after,
            )
        elif _is_rate_limit_or_gateway_error(err_msg):
            secs = _extract_retry_after_seconds(exc, err_msg)
            if retry_after and str(retry_after).strip().isdigit():
                secs = max(5, min(int(str(retry_after).strip()), 300))
            self.trigger_cooldown(secs)
            logger.warning(
                "Swiggy MCP gateway throttle/error status=%s retry_after=%s cooldown_s=%s",
                http_status or ("429" if "429" in err_msg else "-32603"),
                retry_after,
                self.cooldown_seconds_remaining(),
            )

    def _load_cached_metadata(self) -> None:
        meta = self.storage.get_metadata()
        raw_tools = meta.get("tools", [])
        if isinstance(raw_tools, list):
            for t in raw_tools:
                if isinstance(t, dict) and t.get("name"):
                    self._tools[t["name"]] = MCPToolSpec(
                        name=t["name"],
                        description=t.get("description", ""),
                        input_schema=t.get("input_schema", {}),
                    )
        self._active_address = meta.get("active_address")
        self._active_address_id = meta.get("active_address_id")

    def _save_cached_metadata(self) -> None:
        self.storage.set_metadata(
            {
                "tools": [
                    {
                        "name": t.name,
                        "description": t.description,
                        "input_schema": t.input_schema,
                    }
                    for t in self._tools.values()
                ],
                "active_address": self._active_address,
                "active_address_id": self._active_address_id,
            }
        )

    @property
    def mcp_url(self) -> str:
        return get_settings().SWIGGY_MCP_URL

    def is_live_enabled(self) -> bool:
        return bool(get_settings().USE_LIVE_MCP)

    def has_tokens(self) -> bool:
        if get_settings().SWIGGY_MCP_TOKEN:
            return True
        return self.storage.has_tokens()

    def get_status(self) -> Dict[str, Any]:
        live_enabled = self.is_live_enabled() and MCP_SDK_AVAILABLE
        connected = live_enabled and self.has_tokens() and not self._reauth_required
        return {
            "mode": "LIVE_MCP" if connected else "SEED_FALLBACK",
            "connected": connected,
            "tools_discovered": len(self._tools) if connected else 0,
            "active_address": self._active_address if connected else None,
            "cache_backend": cache_service.backend_name,
            "cooldown_seconds_remaining": self.cooldown_seconds_remaining(),
            "reauth_required": self._reauth_required,
            "live_mcp_enabled": live_enabled,
            "last_error": _MCP_IMPORT_ERROR if not MCP_SDK_AVAILABLE else self._last_error,
        }

    def find_tool(self, candidates: List[str]) -> Optional[MCPToolSpec]:
        for name in candidates:
            if name in self._tools:
                return self._tools[name]
        for name in candidates:
            for spec in self._tools.values():
                if name in spec.name.lower():
                    return spec
        return None

    async def start_oauth_flow(
        self, redirect_uri: str = DEFAULT_REDIRECT_URI
    ) -> str:
        """Initiate OAuth 2.1 + PKCE via MCP OAuthClientProvider and return Swiggy authorize URL."""
        if not MCP_SDK_AVAILABLE:
            raise RuntimeError(f"mcp SDK unavailable ({_MCP_IMPORT_ERROR}); using SEED_FALLBACK")
        if self._pending and self._pending.task and not self._pending.task.done():
            self._pending.task.cancel()

        loop = asyncio.get_running_loop()
        url_future: asyncio.Future[str] = loop.create_future()
        callback_future: asyncio.Future[AuthorizationCodeResult] = loop.create_future()
        done_future: asyncio.Future[Dict[str, Any]] = loop.create_future()
        pending = PendingOAuthSession(
            url_future=url_future,
            callback_future=callback_future,
            done_future=done_future,
        )
        self._pending = pending

        async def _redirect_handler(auth_url: str) -> None:
            if not url_future.done():
                url_future.set_result(auth_url)

        async def _callback_handler() -> AuthorizationCodeResult:
            return await asyncio.wait_for(callback_future, timeout=300.0)

        oauth_provider = OAuthClientProvider(
            server_url=self.mcp_url,
            client_metadata=OAuthClientMetadata(
                client_name="Rasadhara Campus Coordinator",
                redirect_uris=[redirect_uri],
                grant_types=["authorization_code", "refresh_token"],
                response_types=["code"],
                token_endpoint_auth_method="none",
            ),
            storage=self.storage,
            redirect_handler=_redirect_handler,
            callback_handler=_callback_handler,
            select_scopes=_select_mcp_scopes,
        )

        async def _run_session() -> None:
            try:
                async with create_mcp_http_client(auth=oauth_provider) as http_client:
                    async with streamable_http_client(
                        self.mcp_url, http_client=http_client
                    ) as (read_stream, write_stream):
                        async with ClientSession(read_stream, write_stream) as session:
                            await session.initialize()
                            await self._bootstrap_session(session)
                self._reauth_required = False
                self._last_error = None
                if not done_future.done():
                    done_future.set_result(self.get_status())
            except Exception as exc:
                logger.warning("Swiggy MCP OAuth flow failed: %s", exc)
                self._last_error = str(exc)
                if not url_future.done():
                    url_future.set_exception(exc)
                if not done_future.done():
                    done_future.set_exception(exc)

        pending.task = asyncio.create_task(_run_session())
        return await asyncio.wait_for(url_future, timeout=15.0)

    async def complete_oauth_callback(
        self, code: str, state: Optional[str] = None, iss: Optional[str] = None
    ) -> Dict[str, Any]:
        """Complete PKCE token exchange, clear old MCP caches, run tools/list + get_addresses, and return status."""
        if not self._pending:
            raise RuntimeError("No pending Swiggy MCP OAuth session. Start at /api/mcp/auth/start.")

        await cache_service.delete_prefix(MCP_CACHE_PREFIX)
        if not self._pending.callback_future.done():
            self._pending.callback_future.set_result(
                AuthorizationCodeResult(code=code, state=state, iss=iss)
            )
        status = await asyncio.wait_for(self._pending.done_future, timeout=25.0)
        await self._persist_store_to_db()
        return status

    async def disconnect(self) -> Dict[str, Any]:
        if self._pending and self._pending.task and not self._pending.task.done():
            self._pending.task.cancel()
        self._pending = None
        await self.close_session()
        await self._delete_store_from_db()
        self.storage.clear()
        self._tools.clear()
        self._active_address = None
        self._active_address_id = None
        self._reauth_required = False
        self._last_error = None
        self._cooldown_until = 0.0
        self._last_http_status = None
        self._last_retry_after = None
        await cache_service.delete_prefix(MCP_CACHE_PREFIX)
        return self.get_status()

    async def refresh_access_token(self) -> bool:
        """Refresh expired/401 Swiggy OAuth access token via POST https://mcp.swiggy.com/auth/token."""
        raw = self.storage.get_raw_tokens()
        refresh_tok = raw.get("refresh_token")
        if not refresh_tok:
            return False

        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    SWIGGY_REFRESH_URL,
                    json={"grant_type": "refresh_token", "refresh_token": refresh_tok},
                    headers={"Accept": "application/json"},
                )
            self._last_http_status = resp.status_code
            self._last_retry_after = resp.headers.get("Retry-After") or resp.headers.get("retry-after")
            if resp.status_code == 200:
                payload = resp.json()
                if isinstance(payload, dict) and payload.get("access_token"):
                    merged = dict(raw)
                    merged.update(payload)
                    if isinstance(payload.get("expires_in"), (int, float)):
                        merged["expires_at"] = time.time() + float(payload["expires_in"])
                    else:
                        merged.pop("expires_at", None)
                    if not merged.get("refresh_token"):
                        merged["refresh_token"] = refresh_tok
                    await self.storage.set_tokens(merged)
                    await self._persist_store_to_db()
                    self._reauth_required = False
                    self._last_error = None
                    logger.info("Swiggy MCP access_token refreshed cleanly via refresh_token")
                    return True
            logger.warning(
                "Swiggy MCP token refresh rejected status=%s retry_after=%s",
                resp.status_code,
                self._last_retry_after,
            )
            if resp.status_code in (400, 401):
                self._reauth_required = True
            elif resp.status_code == 429:
                self.trigger_cooldown(_extract_retry_after_seconds(msg=f"retry-after: {self._last_retry_after or 60}"))
        except Exception as exc:
            logger.warning("Swiggy MCP token refresh error: %s", type(exc).__name__)
        return False

    async def _ensure_valid_access_token(self, force_refresh: bool = False) -> Optional[str]:
        static_token = get_settings().SWIGGY_MCP_TOKEN
        if static_token:
            return static_token

        if not self._db_bootstrapped and self._use_db_persistence:
            await self.bootstrap_tokens_from_db()

        raw = self.storage.get_raw_tokens()
        access_tok = raw.get("access_token")
        if not access_tok:
            return None

        expires_at = raw.get("expires_at")
        expires_in = raw.get("expires_in")
        obtained_at = self.storage.get_token_obtained_at()
        is_expiring = False
        if isinstance(expires_at, (int, float)) and expires_at > 0:
            is_expiring = time.time() >= float(expires_at) - 60.0
        elif isinstance(expires_in, (int, float)) and expires_in > 0 and obtained_at > 0:
            is_expiring = time.time() >= obtained_at + float(expires_in) - 60.0

        if (force_refresh or is_expiring) and raw.get("refresh_token"):
            if await self.refresh_access_token():
                access_tok = self.storage.get_raw_tokens().get("access_token")
        return access_tok

    async def close_session(self) -> None:
        if self._session_stack is not None:
            try:
                await self._session_stack.aclose()
            except BaseException:
                pass
            finally:
                self._session_stack = None
                self._persistent_session = None
        else:
            self._persistent_session = None

    async def _bootstrap_session(self, session: ClientSession) -> None:
        tools_res = await session.list_tools()
        discovered: Dict[str, MCPToolSpec] = {}
        tools_payload: List[Dict[str, Any]] = []
        for t in getattr(tools_res, "tools", []) or []:
            schema = getattr(t, "inputSchema", None) or getattr(t, "input_schema", None) or {}
            schema_dict = schema if isinstance(schema, dict) else {}
            desc = getattr(t, "description", "") or ""
            discovered[t.name] = MCPToolSpec(
                name=t.name,
                description=desc,
                input_schema=schema_dict,
            )
            tools_payload.append({"name": t.name, "description": desc, "input_schema": schema_dict})
        self._tools = discovered
        if tools_payload:
            await cache_service.set_json(MCP_TOOLS_CACHE_KEY, tools_payload, MCP_TOOLS_TTL_SECONDS)

        addr_tool = self.find_tool(["get_addresses", "list_addresses", "addresses"])
        if addr_tool:
            try:
                res = await session.call_tool(addr_tool.name, {})
                payload, _ = _extract_tool_payload(res)
                label, addr_id = _pick_parul_address(payload)
                if label:
                    self._active_address = label
                    self._active_address_id = addr_id
                if label or addr_id:
                    await cache_service.set_json(
                        MCP_ADDRESSES_CACHE_KEY,
                        {"active_address": self._active_address, "active_address_id": self._active_address_id},
                        MCP_ADDRESSES_TTL_SECONDS,
                    )
            except Exception as exc:
                logger.debug("get_addresses during bootstrap failed: %s", exc)

        self._save_cached_metadata()

    def _build_http_client(self) -> Any:
        static_token = get_settings().SWIGGY_MCP_TOKEN
        if static_token:
            return create_mcp_http_client(
                headers={"Authorization": f"Bearer {static_token}"},
            )

        oauth_provider = OAuthClientProvider(
            server_url=self.mcp_url,
            client_metadata=OAuthClientMetadata(
                client_name="Rasadhara Campus Coordinator",
                redirect_uris=[DEFAULT_REDIRECT_URI],
                grant_types=["authorization_code", "refresh_token"],
                response_types=["code"],
                token_endpoint_auth_method="none",
            ),
            storage=self.storage,
            redirect_handler=None,
            callback_handler=None,
            select_scopes=_select_mcp_scopes,
        )
        return create_mcp_http_client(auth=oauth_provider)

    async def _ensure_persistent_session(self) -> ClientSession:
        """Reuse one initialized persistent ClientSession guarded by _session_lock."""
        if self._persistent_session is not None:
            return self._persistent_session

        for attempt in range(2):
            access_tok = await self._ensure_valid_access_token(force_refresh=(attempt == 1))
            if not access_tok:
                raise RuntimeError("unauthenticated (connect Swiggy MCP via /api/mcp/auth/start)")

            async def _on_http_response(response: httpx.Response) -> None:
                if response.status_code in (401, 429) or response.status_code >= 500:
                    retry_after = response.headers.get("Retry-After") or response.headers.get("retry-after")
                    self._last_http_status = response.status_code
                    self._last_retry_after = retry_after
                    logger.warning(
                        "Swiggy MCP HTTP response status=%s retry_after=%s",
                        response.status_code,
                        retry_after,
                    )
                    if response.status_code == 429:
                        secs = int(retry_after) if retry_after and retry_after.strip().isdigit() else DEFAULT_COOLDOWN_SECONDS
                        self.trigger_cooldown(secs)

            stack = AsyncExitStack()
            try:
                http_client = await stack.enter_async_context(
                    create_mcp_http_client(
                        headers={"Authorization": f"Bearer {access_tok}"},
                    )
                )
                http_client.event_hooks.setdefault("response", []).append(_on_http_response)
                read_stream, write_stream = await stack.enter_async_context(
                    streamable_http_client(self.mcp_url, http_client=http_client)
                )
                session = await stack.enter_async_context(ClientSession(read_stream, write_stream))
                await session.initialize()
                if not self._tools:
                    cached_tools = await cache_service.get_json(MCP_TOOLS_CACHE_KEY)
                    if isinstance(cached_tools, list):
                        for t in cached_tools:
                            if isinstance(t, dict) and t.get("name"):
                                self._tools[t["name"]] = MCPToolSpec(
                                    name=t["name"],
                                    description=t.get("description", ""),
                                    input_schema=t.get("input_schema", {}),
                                )
                if not self._tools:
                    await self._bootstrap_session(session)
                self._session_stack = stack
                self._persistent_session = session
                return session
            except BaseException as exc:
                await stack.aclose()
                err_msg = _format_exception(exc)
                if attempt == 0 and (self._last_http_status == 401 or _is_auth_error(err_msg)):
                    if await self.refresh_access_token():
                        continue
                self.record_error(err_msg, exc)
                raise

        raise RuntimeError("unauthenticated (Swiggy MCP token refresh failed)")

    @asynccontextmanager
    async def open_session(self) -> AsyncIterator[ClientSession]:
        """Yield the single persistent ClientSession under _session_lock (no parallel connects)."""
        if not MCP_SDK_AVAILABLE:
            raise RuntimeError(f"mcp SDK unavailable ({_MCP_IMPORT_ERROR}); using SEED_FALLBACK")
        if not self.has_tokens():
            raise RuntimeError("unauthenticated (connect Swiggy MCP via /api/mcp/auth/start)")
        cooldown_rem = self.cooldown_seconds_remaining()
        if cooldown_rem > 0:
            raise RuntimeError(f"gateway_cooldown ({cooldown_rem}s remaining)")

        async with self._session_lock:
            session = await self._ensure_persistent_session()
            try:
                yield session
            except BaseException as exc:
                err_msg = _format_exception(exc)
                self.record_error(err_msg, exc)
                await self.close_session()
                raise

    async def call_tool_on_session(
        self,
        session: ClientSession,
        tool_name: str,
        arguments: Optional[Dict[str, Any]] = None,
    ) -> Tuple[Optional[Any], int, Optional[str], str]:
        """Execute one read-only tool call on an already-initialized shared ClientSession."""
        if tool_name in BLOCKED_ORDER_TOOLS or any(
            b in tool_name.lower() for b in ("place_", "confirm_order", "checkout", "pay_")
        ):
            return None, 0, f"Safety guardrail blocked mutating tool '{tool_name}'", ""

        t0 = time.perf_counter()
        try:
            self._last_http_status = None
            self._last_retry_after = None
            res = await session.call_tool(tool_name, arguments or {})
            latency = max(1, int((time.perf_counter() - t0) * 1000))
            payload, snippet = _extract_tool_payload(res)
            if getattr(res, "is_error", False):
                err_text = snippet or "MCP tool returned error"
                self.record_error(err_text)
                if _is_auth_error(err_text) or _is_rate_limit_or_gateway_error(err_text):
                    await self.close_session()
                return None, latency, err_text, snippet
            self._reauth_required = False
            self._last_error = None
            self._cooldown_until = 0.0
            return payload, latency, None, snippet
        except (OAuthFlowError, OAuthTokenError) as exc:
            latency = max(1, int((time.perf_counter() - t0) * 1000))
            err_msg = _format_exception(exc)
            self._reauth_required = True
            self._last_error = err_msg
            await self.close_session()
            return None, latency, f"auth_expired (-32001/401): {err_msg}", ""
        except BaseException as exc:
            latency = max(1, int((time.perf_counter() - t0) * 1000))
            err_msg = _format_exception(exc)
            self.record_error(err_msg, exc)
            await self.close_session()
            return None, latency, err_msg, ""

    async def call_tool(
        self,
        tool_name: str,
        arguments: Optional[Dict[str, Any]] = None,
    ) -> Tuple[Optional[Any], int, Optional[str], str]:
        """Execute a single read-only MCP tool via Streamable HTTP; returns (payload, latency_ms, err, snippet)."""
        if not MCP_SDK_AVAILABLE:
            return None, 0, f"mcp SDK unavailable ({_MCP_IMPORT_ERROR}); using SEED_FALLBACK", ""
        if tool_name in BLOCKED_ORDER_TOOLS or any(b in tool_name.lower() for b in ("place_", "confirm_order", "checkout", "pay_")):
            return None, 0, f"Safety guardrail blocked mutating tool '{tool_name}'", ""

        if not self.has_tokens():
            return None, 0, "unauthenticated (connect Swiggy MCP via /api/mcp/auth/start)", ""
        cooldown_rem = self.cooldown_seconds_remaining()
        if cooldown_rem > 0:
            return None, 0, f"gateway_cooldown ({cooldown_rem}s remaining)", ""

        t0 = time.perf_counter()
        try:
            async with self.open_session() as session:
                return await self.call_tool_on_session(session, tool_name, arguments)
        except (OAuthFlowError, OAuthTokenError) as exc:
            latency = max(1, int((time.perf_counter() - t0) * 1000))
            err_msg = _format_exception(exc)
            self._reauth_required = True
            self._last_error = err_msg
            return None, latency, f"auth_expired (-32001/401): {err_msg}", ""
        except BaseException as exc:
            latency = max(1, int((time.perf_counter() - t0) * 1000))
            err_msg = _format_exception(exc)
            self.record_error(err_msg, exc)
            return None, latency, err_msg, ""

    async def ensure_address_loaded(self) -> Optional[str]:
        if self._active_address and self._active_address_id:
            return self._active_address
        cached_addr = await cache_service.get_json(MCP_ADDRESSES_CACHE_KEY)
        if isinstance(cached_addr, dict) and cached_addr.get("active_address_id"):
            self._active_address = cached_addr.get("active_address")
            self._active_address_id = cached_addr.get("active_address_id")
            return self._active_address
        if not self.has_tokens():
            return self._active_address
        addr_tool = self.find_tool(["get_addresses", "list_addresses", "addresses"])
        tool_name = addr_tool.name if addr_tool else "get_addresses"
        payload, _, err, _ = await self.call_tool(tool_name, {})
        if payload and not err:
            label, addr_id = _pick_parul_address(payload)
            if label:
                self._active_address = label
                self._active_address_id = addr_id
                self._save_cached_metadata()
                await cache_service.set_json(
                    MCP_ADDRESSES_CACHE_KEY,
                    {"active_address": label, "active_address_id": addr_id},
                    MCP_ADDRESSES_TTL_SECONDS,
                )
        return self._active_address


_swiggy_mcp_client: Optional[SwiggyFoodMCPClient] = None


def get_swiggy_mcp_client() -> SwiggyFoodMCPClient:
    global _swiggy_mcp_client
    if _swiggy_mcp_client is None:
        _swiggy_mcp_client = SwiggyFoodMCPClient()
    return _swiggy_mcp_client
