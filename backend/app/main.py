"""The front door of the API. Every request comes in here."""
import logging
import os

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import exc

from app.errors import Problem
from app.headers import SafeHeaders
from app.limits import SizeLimit
from app.routers import catalog, people, photo_details, photo_search, shop, stock
from app.website import Website

log = logging.getLogger("api")

# The list of every address is for building the app. Online it is turned off.
HIDDEN = {"docs_url": None, "redoc_url": None, "openapi_url": None}
app = FastAPI(title="Jewelry stock", **(HIDDEN if os.environ.get("RENDER") else {}))

app.add_middleware(SizeLimit)
# The iPhone and Android apps run their screens from these addresses inside the
# phone. The web version is on the same address as the API and needs none.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["capacitor://localhost", "https://localhost"],
    allow_methods=["*"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=86400,
)
app.add_middleware(SafeHeaders)  # added last, so it covers the answers of the others

for part in (people, catalog, stock, photo_search, photo_details, shop):
    app.include_router(part.router, prefix="/api/v1")


@app.get("/api/v1/health", tags=["health"])
def health():
    return {"status": "ok"}


@app.exception_handler(Problem)
def show_problem(request, problem: Problem):
    return JSONResponse({"detail": problem.detail}, status_code=problem.status)


@app.exception_handler(RequestValidationError)
def show_what_is_wrong(request, error: RequestValidationError):
    """Says which field is wrong, without repeating what was sent: it can be a
    PIN, or something that cannot be sent back."""
    wrong = [{key: part[key] for key in ("loc", "msg", "type")} for part in error.errors()]
    return JSONResponse({"detail": wrong}, status_code=422)


@app.exception_handler(exc.OperationalError)
@app.exception_handler(exc.InterfaceError)
@app.exception_handler(exc.TimeoutError)
def database_is_busy(request, error):
    """Nothing was saved. The phone keeps its change and sends it again."""
    log.error("The database did not answer: %s", type(error.__cause__ or error).__name__)
    return JSONResponse({"detail": "The server is busy. Try again soon"}, status_code=504)


# Online, one server gives both the API and the web version. On this computer
# WEB_DIR is not set, and Caddy gives the web version instead.
if os.environ.get("WEB_DIR"):
    app.mount("/", Website(directory=os.environ["WEB_DIR"], html=True))
