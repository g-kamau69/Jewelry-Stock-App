"""The front door of the API. Every request comes in here."""
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.errors import Problem
from app.routers import catalog, people, photo_search, stock
from app.website import Website

app = FastAPI(title="Jewelry stock")

# The iPhone and Android apps run their screens from these addresses inside the
# phone. The web version is on the same address as the API and needs none.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["capacitor://localhost", "https://localhost"],
    allow_methods=["*"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=86400,
)

for part in (people, catalog, stock, photo_search):
    app.include_router(part.router, prefix="/api/v1")


@app.get("/api/v1/health", tags=["health"])
def health():
    return {"status": "ok"}


@app.exception_handler(Problem)
def show_problem(request, problem: Problem):
    return JSONResponse({"detail": problem.detail}, status_code=problem.status)


# Online, one server gives both the API and the web version. On this computer
# WEB_DIR is not set, and Caddy gives the web version instead.
if os.environ.get("WEB_DIR"):
    app.mount("/", Website(directory=os.environ["WEB_DIR"], html=True))
