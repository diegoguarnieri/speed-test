import { ENDPOINTS, SAVE_TIMEOUT_MS } from './config.js';

// Saves a result through the same-origin results service. Resolves to true on success.
export async function saveResult(result) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SAVE_TIMEOUT_MS);
    try {
        const response = await fetch(ENDPOINTS.results, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(result),
            cache: 'no-store',
            signal: controller.signal
        });
        return response.ok;
    } catch {
        return false;
    } finally {
        clearTimeout(timeout);
    }
}
