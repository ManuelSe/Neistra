"""One production origin for the application API and the Vite build."""

from __future__ import annotations

import os
import re
from dataclasses import replace
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, PlainTextResponse
from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from neistra_api.main import create_app
from neistra_api.settings import Settings


class SameOrigin:
    def __init__(self, app: ASGIApp, origin: str) -> None:
        self.app = app
        self.origin = origin
        self.authority = urlsplit(origin).netloc

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in {"http", "websocket"}:
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        hosts = [h.lower() for h in headers.getlist("host")]
        origins = headers.getlist("origin")
        websocket = scope["type"] == "websocket"
        if hosts != [self.authority] or ((origins or websocket) and origins != [self.origin]):
            if websocket:
                await send({"type": "websocket.close", "code": 1008})
            else:
                await PlainTextResponse("Forbidden host or origin", status_code=403)(
                    scope, receive, send
                )
            return

        async def respond(message: Message) -> None:
            if message["type"] == "http.response.start":
                result = MutableHeaders(scope=message)
                result["X-Content-Type-Options"] = "nosniff"
                result["X-Frame-Options"] = "DENY"
                if scope["path"] == "/api/v1/health" and "NEISTRA_INSTANCE_ID" in os.environ:
                    result["X-Neistra-Instance"] = os.environ["NEISTRA_INSTANCE_ID"]
            await send(message)

        await self.app(scope, receive, respond)


_PUBLIC = re.compile(
    r"index\.html|brand/neistra-[\w-]+\.(?:svg|png)|licenses/molstar\.txt|"
    r"assets/[\w.-]+\.(?:js|css|wasm|png|svg|woff2?)"
)


def application(dist: Path, origin: str, *, local_settings: bool = False) -> FastAPI:
    settings = replace(
        Settings.from_env(),
        auto_create_schema=False,
        enable_test_routes=False,
        cors_origins=(),
        standalone_origin=origin,
        local_settings=local_settings,
    )
    app = create_app(settings)
    app.add_middleware(SameOrigin, origin=origin)
    if dist.is_symlink() or not (dist / "index.html").is_file():
        raise RuntimeError("Missing production frontend. Run neistra repair.")

    default = app.router.default

    async def frontend(scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in {"GET", "HEAD"}:
            await default(scope, receive, send)
            return
        path = scope["path"].removeprefix("/")
        if not path or (
            path.partition("/")[0] not in {"api", "ws", "assets", "brand", "licenses"}
            and all(re.fullmatch(r"[\w-]*", part) for part in path.split("/"))
        ):
            path = "index.html"
        file = dist / path
        if (
            not _PUBLIC.fullmatch(path)
            or file.parent.is_symlink()
            or file.is_symlink()
            or not file.is_file()
        ):
            raise HTTPException(status_code=404)
        media_type = {".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm"}
        response = FileResponse(
            file, headers={"Cache-Control": "no-cache"}, media_type=media_type.get(file.suffix)
        )
        await response(scope, receive, send)

    app.router.default = frontend

    return app
