"""Counts how often something was tried in the last minutes."""
import time


class Tries:
    """Counts tries in memory. A restart forgets them, and that is fine: the
    lock on a real phone number is kept in the database."""

    def __init__(self, most: int, seconds: int, room: int = 10_000):
        self.most, self.seconds, self.room = most, seconds, room
        self.seen: dict[str, tuple[int, float]] = {}

    def used_up(self, key: str) -> bool:
        return self.count(key) >= self.most

    def count(self, key: str) -> int:
        count, until = self.seen.get(key, (0, 0.0))
        return count if until > time.monotonic() else 0

    def add(self, key: str) -> None:
        if len(self.seen) >= self.room and key not in self.seen:
            self.make_room()
        count = self.count(key)
        until = self.seen[key][1] if count else time.monotonic() + self.seconds
        self.seen[key] = (count + 1, until)

    def take_back(self, key: str) -> None:
        if count := self.count(key):
            self.seen[key] = (count - 1, self.seen[key][1])

    def make_room(self) -> None:
        current = time.monotonic()
        self.seen = {key: row for key, row in self.seen.items() if row[1] > current}
        while len(self.seen) >= self.room:
            del self.seen[next(iter(self.seen))]  # the oldest
