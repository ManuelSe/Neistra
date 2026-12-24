"""Standalone network settings. Only serve() requires the application environment."""

from __future__ import annotations

import ipaddress
import os
import re
import socket
import ssl
from pathlib import Path
from typing import Any


def validate_host(host: str) -> str:
    """Reject URLs, scoped addresses and ambiguous numeric IPv4 spellings."""
    if "%" not in host:
        try:
            return str(ipaddress.ip_address(host))
        except ValueError:
            pass
    labels = host.lower().split(".")
    if (
        len(host) > 253
        or any(not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", s) for s in labels)
        or re.fullmatch(r"(?:[0-9]+|0x[0-9a-f]*)", labels[-1])
    ):
        raise ValueError("Use a hostname or IP address without scheme, port or path.")
    return host.lower()


def _certificate_names(context: ssl.SSLContext, cert: Path) -> list[str]:
    # A local handshake checks validity dates, server usage and key possession
    # without opening a socket. Client trust in the issuer remains independent.
    client = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    client.check_hostname = False
    client.verify_flags |= ssl.VERIFY_X509_PARTIAL_CHAIN
    client.load_verify_locations(cafile=str(cert))
    incoming, outgoing = ssl.MemoryBIO(), ssl.MemoryBIO()
    peer = client.wrap_bio(incoming, outgoing)
    server = context.wrap_bio(outgoing, incoming, server_side=True)
    for _ in range(10):
        try:
            peer.do_handshake()
            break
        except ssl.SSLWantReadError:
            try:
                server.do_handshake()
            except ssl.SSLWantReadError:
                pass
    else:
        raise ValueError("Could not complete the server certificate handshake.")
    certificate: dict[str, Any] = dict(peer.getpeercert() or {})
    return [
        str(ipaddress.ip_address(name)) if kind == "IP Address" else name.lower()
        for kind, name in certificate.get("subjectAltName", ())
        if kind in {"DNS", "IP Address"}
    ]


def _network(
    host: str, port: int, cert: Path | None, key: Path | None
) -> tuple[str, ssl.SSLContext | None]:
    host = validate_host(host)
    if not 1 <= port <= 65535:
        raise ValueError("Use a port from 1 to 65535.")
    if (cert is None) != (key is None):
        raise ValueError("Supply both --cert-file and --key-file for HTTPS.")
    wildcard = host in {"0.0.0.0", "::"}
    name = host
    context = None
    if cert is not None and key is not None:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        if not cert.is_file() or not key.is_file():
            raise ValueError("Supply readable certificate and private key files.")
        try:
            context.load_cert_chain(cert, key, password="")
            names = _certificate_names(context, cert)
        except (OSError, ValueError) as exc:
            raise ValueError(
                "Check TLS file permissions, PEM chain, validity dates and matching "
                "unencrypted private key."
            ) from exc
        if wildcard or (
            host not in names
            and not any(n.startswith("*.") and host.partition(".")[2] == n[2:] for n in names)
        ):
            # Binding an interface address is independent of the DNS name
            # clients use. Never select a wildcard literal as a browser URL.
            if not wildcard and not _is_ip(host):
                raise ValueError("The supplied certificate must cover the configured hostname.")
            choices = [
                n
                for n in names
                if not n.startswith("*.")
                and n not in {"0.0.0.0", "::"}
                and (wildcard or not _is_ip(n))
            ]
            if not choices:
                raise ValueError("Supply a matching DNS name or IP subject alternative name.")
            name = validate_host(choices[0])
    elif wildcard:
        name = validate_host(socket.gethostname())
    if name in {"0.0.0.0", "::"}:
        raise ValueError("Use a concrete hostname for the browser URL.")
    if ":" in name:
        name = f"[{name}]"
    scheme, default = ("https", 443) if context else ("http", 80)
    suffix = "" if port == default else f":{port}"
    return f"{scheme}://{name}{suffix}", context


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return False
    return True


def endpoint(host: str, port: int, cert: Path | None, key: Path | None) -> str:
    return _network(host, port, cert, key)[0]


def serve() -> None:
    import uvicorn

    host, port = os.environ["NEISTRA_HOST"], int(os.environ["NEISTRA_PORT"])
    cert, key = os.getenv("NEISTRA_CERT_FILE"), os.getenv("NEISTRA_KEY_FILE")
    origin, context = _network(host, port, Path(cert) if cert else None, Path(key) if key else None)
    os.environ.update(NEISTRA_ENABLE_TEST_ROUTES="0", NEISTRA_AUTO_CREATE_SCHEMA="0")
    from neistra_api.standalone import application

    dist = Path.cwd() / "apps/web/dist"
    for credential in (cert, key):
        if credential and Path(credential).resolve().is_relative_to(dist.resolve()):
            raise ValueError("Keep TLS files outside the public frontend directory.")
    uvicorn.run(
        application(dist, origin, local_settings=host in {"127.0.0.1", "::1", "localhost"}),
        host=host,
        port=port,
        ssl_context_factory=(lambda *_: context) if context is not None else None,
        proxy_headers=False,
        access_log=False,
        log_level="warning",
    )


if __name__ == "__main__":
    serve()
