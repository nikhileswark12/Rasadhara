import json
import logging
import random
import time
from typing import Any, Dict, Literal, Optional, Tuple

import redis.asyncio as aioredis
from redis.exceptions import RedisError

from app.core.config import get_settings

logger = logging.getLogger(__name__)

CacheLookupSource = Literal["REDIS_HIT", "MEMORY_HIT", "MISS"]


class CacheService:
    """Async Redis cache with transparent in-memory TTL fallback and ±10% TTL jitter."""

    def __init__(self) -> None:
        self._redis: Optional[aioredis.Redis] = None
        self._redis_available: bool = False
        self._warned_down: bool = False
        self._memory: Dict[str, Tuple[float, str]] = {}

    @property
    def backend_name(self) -> Literal["redis", "memory_fallback"]:
        return "redis" if (self._redis is not None and self._redis_available) else "memory_fallback"

    def _warn_once(self, reason: str) -> None:
        if not self._warned_down:
            self._warned_down = True
            logger.warning("Redis cache unavailable (%s); falling back to in-memory TTL cache.", reason)

    async def connect(self) -> None:
        settings = get_settings()
        if self._redis is not None:
            return
        try:
            client = aioredis.from_url(
                settings.REDIS_URL,
                decode_responses=True,
                socket_connect_timeout=2,
                socket_timeout=2,
                health_check_interval=30,
            )
            await client.ping()
            self._redis = client
            self._redis_available = True
            self._warned_down = False
            logger.info("Connected async Redis cache at %s", settings.REDIS_URL)
        except Exception as exc:
            self._redis = None
            self._redis_available = False
            self._warn_once(str(exc))

    async def close(self) -> None:
        if self._redis is not None:
            try:
                await self._redis.aclose()
            except Exception:
                pass
            self._redis = None
            self._redis_available = False

    async def ping_ok(self) -> bool:
        if self._redis is None or not self._redis_available:
            return False
        try:
            return bool(await self._redis.ping())
        except Exception:
            self._redis_available = False
            return False

    def _jittered_ttl(self, ttl_seconds: int) -> int:
        if ttl_seconds <= 1:
            return 1
        return max(1, int(round(ttl_seconds * random.uniform(0.9, 1.1))))

    def _memory_get(self, key: str) -> Optional[Any]:
        entry = self._memory.get(key)
        if entry is None:
            return None
        expires_at, raw = entry
        if time.monotonic() >= expires_at:
            self._memory.pop(key, None)
            return None
        try:
            return json.loads(raw)
        except Exception:
            self._memory.pop(key, None)
            return None

    def _memory_set(self, key: str, raw: str, ttl: int) -> None:
        self._memory[key] = (time.monotonic() + ttl, raw)

    async def get_json_with_source(
        self, key: str
    ) -> Tuple[Optional[Any], CacheLookupSource]:
        if self._redis is not None and self._redis_available:
            try:
                raw = await self._redis.get(key)
                if raw is not None:
                    return json.loads(raw), "REDIS_HIT"
                return None, "MISS"
            except (RedisError, Exception) as exc:
                self._redis_available = False
                self._warn_once(str(exc))

        mem_val = self._memory_get(key)
        if mem_val is not None:
            return mem_val, "MEMORY_HIT"
        return None, "MISS"

    async def get_json(self, key: str) -> Optional[Any]:
        val, _ = await self.get_json_with_source(key)
        return val

    async def set_json(self, key: str, value: Any, ttl_seconds: int) -> None:
        jittered = self._jittered_ttl(ttl_seconds)
        raw = json.dumps(value, ensure_ascii=False, default=str)

        if self._redis is not None and self._redis_available:
            try:
                await self._redis.set(key, raw, ex=jittered)
                return
            except (RedisError, Exception) as exc:
                self._redis_available = False
                self._warn_once(str(exc))

        self._memory_set(key, raw, jittered)

    async def delete(self, *keys: str) -> None:
        if not keys:
            return
        for k in keys:
            self._memory.pop(k, None)
        if self._redis is not None and self._redis_available:
            try:
                await self._redis.delete(*keys)
            except (RedisError, Exception) as exc:
                self._redis_available = False
                self._warn_once(str(exc))

    async def delete_prefix(self, prefix: str) -> None:
        for k in [key for key in self._memory if key.startswith(prefix)]:
            self._memory.pop(k, None)

        if self._redis is not None and self._redis_available:
            try:
                batch: list[str] = []
                async for key in self._redis.scan_iter(match=f"{prefix}*", count=100):
                    batch.append(key)
                    if len(batch) >= 100:
                        await self._redis.delete(*batch)
                        batch.clear()
                if batch:
                    await self._redis.delete(*batch)
            except (RedisError, Exception) as exc:
                self._redis_available = False
                self._warn_once(str(exc))


cache_service = CacheService()
