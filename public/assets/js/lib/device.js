// Device classification and the browser details saved with each result.
// The server adds the client IP address and User-Agent header itself.

export function getDeviceType() {
    const iPadDesktopMode = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    const mobile = navigator.userAgentData?.mobile
        || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
        || iPadDesktopMode;
    return mobile ? 'mobile' : 'desktop';
}

export function getConnectionInfo() {
    return navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
}

// Field names must match CLIENT_INFO_FIELDS in server/speedtest_results/validation.py.
export function collectClientInfo() {
    const connection = getConnectionInfo();
    return {
        platform: navigator.userAgentData?.platform || navigator.platform || null,
        language: navigator.language || null,
        languages: navigator.languages ? Array.from(navigator.languages).slice(0, 10) : null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
        timezone_offset_min: -new Date().getTimezoneOffset(),
        screen_width: screen.width,
        screen_height: screen.height,
        viewport_width: innerWidth,
        viewport_height: innerHeight,
        pixel_ratio: window.devicePixelRatio || null,
        color_depth: screen.colorDepth || null,
        cpu_cores: navigator.hardwareConcurrency ?? null,
        device_memory_gb: navigator.deviceMemory ?? null,
        touch_points: navigator.maxTouchPoints ?? null,
        connection_type: connection?.type ?? null,
        effective_type: connection?.effectiveType ?? null,
        downlink_mbps: connection?.downlink ?? null,
        rtt_ms: connection?.rtt ?? null,
        save_data: connection?.saveData ?? null
    };
}
