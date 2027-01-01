"""The one error the services raise when a request cannot be done."""


class Problem(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def not_found(what: str) -> Problem:
    # Another shop's row gets this same answer, as if it did not exist.
    return Problem(404, f"{what} not found")
