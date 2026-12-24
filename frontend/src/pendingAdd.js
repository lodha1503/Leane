// "Add to cart" pressed while logged out: remembered until the login is done.
const KEY = "leane.pendingAdd";
export const savePendingAdd = (line) => sessionStorage.setItem(KEY, JSON.stringify(line));
export function takePendingAdd() {
    const saved = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    try { return saved ? JSON.parse(saved) : null; } catch { return null; }
}
