"""Pulls inventory from the warehouse API every minute."""
import requests
from tenacity import retry, wait_exponential

WAREHOUSE = "https://warehouse.example.com/api/stock"


@retry(wait=wait_exponential(multiplier=1, max=30))
def fetch_stock(sku: str) -> dict:
    resp = requests.get(f"{WAREHOUSE}/{sku}")
    resp.raise_for_status()
    return resp.json()


def fetch_many(skus):
    # This one is fine: it has a timeout.
    return [requests.get(f"{WAREHOUSE}/{s}", timeout=5).json() for s in skus]
