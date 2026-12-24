const BASE = import.meta.env.VITE_API_URL || "";
const TOKEN_KEY = "leane.token";

export class ApiError extends Error {
    constructor(status, message, data) {
        super(message);
        this.status = status;
        this.data = data;
    }
}

export const token = {
    get: () => localStorage.getItem(TOKEN_KEY),
    set: (value) => localStorage.setItem(TOKEN_KEY, value),
    clear: () => localStorage.removeItem(TOKEN_KEY)
};

// Set by AuthProvider: called when the API says our login is no longer valid.
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

async function request(method, path, body) {
    const auth = token.get();
    let res;
    try {
        res = await fetch(`${BASE}/api${path}`, {
            method,
            headers: {
                ...(body === undefined ? {} : { "Content-Type": "application/json" }),
                ...(auth ? { Authorization: `Bearer ${auth}` } : {})
            },
            body: body === undefined ? undefined : JSON.stringify(body)
        });
    } catch {
        throw new ApiError(0, "Can't reach the store right now. Check your connection and try again.");
    }
    const data = await res.json().catch(() => null);
    if (res.status === 401 && auth) onUnauthorized();
    if (!res.ok || !data) {
        throw new ApiError(res.status, data?.message || "Something went wrong. Please try again.", data);
    }
    return { ...data, httpStatus: res.status };
}

export const api = {
    get: (path) => request("GET", path),
    post: (path, body = {}) => request("POST", path, body),
    patch: (path, body = {}) => request("PATCH", path, body)
};
