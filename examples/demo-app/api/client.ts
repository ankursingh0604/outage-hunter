// Calls the payments service. Retries on any error.
const PAYMENTS_URL = process.env.PAYMENTS_URL ?? "http://payments.internal";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function charge(orderId: string, cents: number): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(`${PAYMENTS_URL}/charges`, {
        method: "POST",
        body: JSON.stringify({ orderId, cents }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) return res;
      lastError = new Error(`payments returned ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await sleep(1000);
  }
  throw lastError;
}
