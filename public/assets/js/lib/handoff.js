// Passes the finished test from the test page to result.html without putting
// values in the URL. sessionStorage is per tab, stays in the browser, and is
// never sent to the server (it is not a cookie).
const KEY = 'northstar:lastResult';

export function storeLastResult(result) {
    try {
        sessionStorage.setItem(KEY, JSON.stringify(result));
        return true;
    } catch {
        return false;
    }
}

export function readLastResult() {
    try {
        const value = JSON.parse(sessionStorage.getItem(KEY));
        return value && typeof value === 'object' ? value : null;
    } catch {
        return null;
    }
}
