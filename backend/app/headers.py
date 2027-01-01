"""Tells the browser to be careful with every answer."""
import os

from starlette.datastructures import MutableHeaders

ALWAYS = {
    "X-Content-Type-Options": "nosniff",  # a file is what we say it is
    "X-Frame-Options": "DENY",  # no other site can show the app inside its own page
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",  # not for search engines
}


class SafeHeaders:
    def __init__(self, app):
        self.app = app
        self.extra = dict(ALWAYS)
        if os.environ.get("RENDER"):  # on this computer there is no https
            self.extra["Strict-Transport-Security"] = "max-age=31536000"

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def send_more(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.update(self.extra)
                if scope["path"].startswith("/api/"):
                    # Stock and prices are never kept by a browser or a proxy.
                    headers.setdefault("Cache-Control", "no-store")
            await send(message)

        await self.app(scope, receive, send_more)
