/**
 * SMS Extractor Client
 * Calls the local Python FastAPI inference server at localhost:8001.
 * This is the only place in the backend that knows about the inference server address.
 * Never expose the inference server port publicly.
 */

const INFERENCE_URL = process.env.SMS_INFERENCE_URL || "http://127.0.0.1:8001";
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Send raw SMS text to the inference server for classification + extraction.
 *
 * @param {string} text - Raw SMS message text
 * @returns {Promise<{
 *   isFinancial: boolean,
 *   confidence: number,
 *   requiresReview: boolean,
 *   amount: number | null,
 *   currency: string | null,
 *   merchant: string | null,
 *   date: string | null,
 *   paymentMethod: string | null,
 *   transactionType: string | null,
 *   accountRef: string | null,
 *   rawEntities: object,
 *   inferenceMs: number,
 * }>}
 */
export async function extractFromSMS(text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${INFERENCE_URL}/extract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Inference server error ${response.status}: ${body}`);
    }

    return await response.json();
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("Inference server timed out after 10s");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Check that the inference server is reachable.
 * Call this at backend startup to fail fast if the model is not running.
 *
 * @returns {Promise<boolean>}
 */
export async function checkInferenceHealth() {
  try {
    const res = await fetch(`${INFERENCE_URL}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
