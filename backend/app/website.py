"""Gives out the web version of the app, when the API and it share one server."""
from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles


class Website(StaticFiles):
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
        return response
