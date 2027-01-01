"""The photo bucket. The server only hands out short-lived links to it."""
import os
from functools import lru_cache

import boto3
from botocore.config import Config

from app.errors import Problem

CONTENT_TYPE = "image/jpeg"
UPLOAD_SECONDS = 15 * 60
VIEW_SECONDS = 7 * 24 * 60 * 60  # the longest S3 allows


def is_ready() -> bool:
    return bool(os.environ.get("S3_BUCKET"))


@lru_cache
def client():
    return boto3.client(
        "s3",
        endpoint_url=os.environ.get("S3_ENDPOINT") or None,
        region_name=os.environ.get("S3_REGION") or "auto",
        aws_access_key_id=os.environ["S3_KEY_ID"],
        aws_secret_access_key=os.environ["S3_SECRET"],
        config=Config(
            signature_version="s3v4",
            connect_timeout=5,
            read_timeout=10,
            s3={"addressing_style": "path"},  # Neon needs it, the others allow it
        ),
    )


def upload_link(key: str, size: int) -> str:
    if not is_ready():
        raise Problem(503, "Photo storage is not set up yet")
    # The size and type are part of the signature, so nothing else fits.
    return client().generate_presigned_url(
        "put_object",
        Params={
            "Bucket": os.environ["S3_BUCKET"],
            "Key": key,
            "ContentType": CONTENT_TYPE,
            "ContentLength": size,
        },
        ExpiresIn=UPLOAD_SECONDS,
    )


def view_link(key: str) -> str | None:
    if not is_ready():
        return None
    return client().generate_presigned_url(
        "get_object",
        Params={"Bucket": os.environ["S3_BUCKET"], "Key": key},
        ExpiresIn=VIEW_SECONDS,
    )


def read(key: str) -> bytes:
    """One photo from the bucket. Only the worker needs this."""
    if not is_ready():
        raise Problem(503, "Photo storage is not set up yet")
    answer = client().get_object(Bucket=os.environ["S3_BUCKET"], Key=key)
    return answer["Body"].read()
