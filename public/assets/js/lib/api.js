import { ENDPOINTS, SAVE_TIMEOUT_MS } from './config.js';

// Saves a result through the same-origin results service.
// Resolves to the saved result's id, or null if it could not be saved.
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
        if (!response.ok) return null;
        const { id } = await response.json();
        return Number.isInteger(id) ? id : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

// Lists the newest results (public fields only). Pass `before` (a result id)
// to get the page after it. Resolves to { results, next_before }.
export async function fetchResults({ limit, before } = {}) {
    const params = new URLSearchParams();
    if (limit) params.set('limit', limit);
    if (before) params.set('before', before);
    const query = params.toString();
    const response = await fetch(`${ENDPOINTS.results}${query ? `?${query}` : ''}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Results request failed with HTTP ${response.status}`);
    return response.json();
}
