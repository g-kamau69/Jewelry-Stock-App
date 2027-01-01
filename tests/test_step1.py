"""Checks for step 1. Run from the project folder, after the database is up:

    python -m unittest discover -s tests -v
"""
import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def docker(*args):
    result = subprocess.run(
        ["docker", *args], cwd=ROOT, capture_output=True, text=True
    )
    if result.returncode != 0:
        raise AssertionError(result.stderr.strip() or "docker command failed")
    return result.stdout.strip()


class Step1Database(unittest.TestCase):
    def db_config(self):
        config = json.loads(docker("compose", "config", "--format", "json"))
        self.assertIn("db", config["services"], "No service called db")
        return config["services"]["db"]

    def test_uses_postgres_17(self):
        image = self.db_config().get("image", "")
        self.assertTrue(image.startswith("postgres:17"), "Image is: " + image)

    def test_only_this_computer_can_connect(self):
        ports = self.db_config().get("ports", [])
        self.assertTrue(ports, "No ports set")
        self.assertEqual(ports[0].get("host_ip"), "127.0.0.1")

    def test_data_is_kept_in_a_volume(self):
        targets = [v["target"] for v in self.db_config().get("volumes", [])]
        self.assertIn("/var/lib/postgresql/data", targets)

    def test_database_is_healthy(self):
        container = docker("compose", "ps", "-q", "db")
        self.assertTrue(container, "Not running. Try: docker compose up -d --wait")
        status = docker("inspect", "-f", "{{.State.Health.Status}}", container)
        self.assertEqual(status, "healthy")

    def test_jewelry_database_exists(self):
        name = docker(
            "compose", "exec", "-T", "db", "sh", "-c",
            'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" '
            '-tAc "select current_database()"',
        )
        self.assertEqual(name, "jewelry")


if __name__ == "__main__":
    unittest.main()
