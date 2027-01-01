"""Gives out the web version of the app, when the API and it share one server."""
import os
from urllib.parse import urlsplit

from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles



def allowed_sources() -> str:
    """Tells the browser what the app may load. Anything else is blocked, so
    code that someone sneaks into the page does not run."""
    bucket = urlsplit(os.environ.get("S3_ENDPOINT", ""))
    photos = f" {bucket.scheme}://{bucket.netloc}" if bucket.netloc else ""
    return "; ".join([
        "default-src 'self'",
        f"img-src 'self' blob: data:{photos}",
        f"connect-src 'self'{photos}",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ])


class Website(StaticFiles):
    def __init__(self, **options):
        super().__init__(**options)
        self.sources = allowed_sources()

    async def get_response(self, path, scope):
        if path.replace("\\", "/").startswith("api/"):
            raise HTTPException(404)  # a wrong API address is not a page
        response = await super().get_response(path, scope)
        # File names in /assets change with their content, so they keep forever.
        # Everything else is checked each time, so updates reach the phone.
        forever = scope["path"].startswith("/assets/") and response.status_code == 200
        response.headers["Cache-Control"] = (
            "public, max-age=31536000, immutable" if forever else "no-cache"
        )
        response.headers["Content-Security-Policy"] = self.sources
        return response
