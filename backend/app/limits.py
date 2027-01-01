"""Keeps one caller from using up the server.

Checking a PIN takes 64 MB of memory, and a big file is held in memory too. Too
many at once would stop the server for every shop.
"""
import os
from contextlib import contextmanager
from ipaddress import IPv6Address, ip_address, ip_network

from fastapi import Depends, Request
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException

from app.database import get_db
from app.services import accounts

MB = 1_000_000
SMALL = 20_000  # the most that someone who is not logged in may send
BIGGEST = 5 * MB  # a spreadsheet. A full batch of changes from a phone fits too

open_db = contextmanager(get_db)


# ---- How much one request may send ------------------------------------------


class SizeLimit:
    """Stops a request that is too big while it arrives, not after."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = dict(scope["headers"])
        announced = headers.get(b"content-length", b"")
        size = int(announced) if announced.isdigit() else 0
        arrived, known = 0, False

        async def check():
            nonlocal known
            if max(size, arrived) > SMALL and not known:
                try:
                    known = await run_in_threadpool(logged_in, headers.get(b"authorization", b""))
                except SQLAlchemyError:
                    raise HTTPException(504, "The server is busy. Try again soon") from None
                if not known:
                    raise HTTPException(401, "Log in first")
            if max(size, arrived) > BIGGEST:
                raise HTTPException(413, f"This is too big. The most is {BIGGEST // MB} MB")

        async def receive_checked():
            nonlocal arrived
            if not arrived:
                await check()  # before the first part is read
            message = await receive()
            arrived += len(message.get("body", b""))
            await check()
            return message

        await self.app(scope, receive_checked, send)


def logged_in(header: bytes) -> bool:
    kind, _, token = header.decode("latin-1").partition(" ")
    if kind.lower() != "bearer":
        return False
    with open_db() as db:
        return accounts.who_is(db, token.strip()) is not None


# ---- How many slow things run at once ---------------------------------------


async def turn():
    yield


# The others wait for their turn, without holding up quick requests.
PinTurn = Depends(turn, scope="function", max_concurrency=2)
FileTurn = Depends(turn, scope="function", max_concurrency=2)


# ---- Who is asking ----------------------------------------------------------


def address(request: Request) -> str:
    """Where a request comes from.

    Render's edge writes CF-Connecting-IP itself. X-Forwarded-For can be made up
    by the caller, so it is not used.
    """
    where = request.client.host if request.client else ""
    if os.environ.get("RENDER"):
        where = request.headers.get("cf-connecting-ip", where)
    try:
        ip = ip_address(where)
    except ValueError:
        return where[:64]
    # One home or phone gets a whole /64 of IPv6 addresses.
    return str(ip_network((ip, 64), strict=False)) if isinstance(ip, IPv6Address) else str(ip)
