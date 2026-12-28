"""Concurrent HTTP and local source fetcher with retry and optional disk cache."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import logging
from pathlib import Path
import time
import urllib.error
import urllib.request

logger = logging.getLogger(__name__)

LOCAL_PREFIX = "local:"
DEFAULT_TIMEOUT = 25
DEFAULT_CONCURRENCY = 8
MAX_ATTEMPTS = 3


class SourceFetchError(RuntimeError):
    """Raised when a local or required remote source cannot be read."""


def resolve_local_source(inputs_dir: Path, uri: str) -> Path:
    """Resolve a ``local:`` URI safely within ``inputs_dir``."""
    rel = Path(uri.removeprefix(LOCAL_PREFIX).strip())
    if rel.is_absolute() or ".." in rel.parts:
        raise SourceFetchError(f"Unsafe local source path: {uri!r}")
    root = inputs_dir.resolve()
    current = root
    for part in rel.parts:
        current = current / part
        if current.is_symlink():
            raise SourceFetchError(f"Symlinks are not allowed in local sources: {uri!r}")
    if not current.is_file():
        raise SourceFetchError(f"Missing local source file: {current}")
    return current


def _fetch_one(url: str, timeout: int, cache_dir: Path | None) -> str:
    cache_file: Path | None = None
    if cache_dir is not None:
        digest = hashlib.sha256(url.encode("utf-8")).hexdigest()[:24]
        cache_file = cache_dir / f"{digest}.txt"
        if cache_file.is_file():
            return cache_file.read_text(encoding="utf-8")

    last_exc: Exception | None = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "proxy-assets-rulebuild/0.1"},
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
            text = raw.decode("utf-8")
            if not text.strip():
                raise SourceFetchError("Empty response body")
            if cache_file is not None:
                cache_dir.mkdir(parents=True, exist_ok=True)
                cache_file.write_text(text, encoding="utf-8")
            return text
        except (urllib.error.URLError, TimeoutError, UnicodeDecodeError, SourceFetchError) as exc:
            last_exc = exc
            if attempt < MAX_ATTEMPTS:
                time.sleep(0.8 * attempt)

    raise SourceFetchError(f"Failed to fetch {url}: {last_exc}")


def fetch_all_sources(
    uris: list[str],
    *,
    inputs_dir: Path,
    timeout: int = DEFAULT_TIMEOUT,
    concurrency: int = DEFAULT_CONCURRENCY,
    cache_dir: Path | None = None,
) -> tuple[dict[str, str], list[str]]:
    """Fetch unique local and remote URIs concurrently.

    Local source failures raise immediately; remote failures are returned in
    ``failed_urls`` so the caller can either fail strict or degrade gracefully.
    """
    unique_uris = list(dict.fromkeys(uris))
    results: dict[str, str] = {}
    remote_urls: list[str] = []

    for uri in unique_uris:
        if uri.startswith(LOCAL_PREFIX):
            path = resolve_local_source(inputs_dir, uri)
            results[uri] = path.read_text(encoding="utf-8")
        else:
            remote_urls.append(uri)

    if not remote_urls:
        return results, []

    failed: list[str] = []
    workers = max(1, min(concurrency, len(remote_urls)))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        future_map = {
            pool.submit(_fetch_one, url, timeout, cache_dir): url
            for url in remote_urls
        }
        for future in as_completed(future_map):
            url = future_map[future]
            try:
                results[url] = future.result()
            except Exception as exc:  # noqa: BLE001
                logger.warning("Upstream source unavailable: %s (%s)", url, exc)
                failed.append(url)

    return results, sorted(failed)
