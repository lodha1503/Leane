const TEN_MINUTES = 10 * 60_000;

/*
 * Render puts a free service to sleep after 15 minutes without a visitor, and the next one
 * then waits about 25 seconds. So the server visits its own public address in between.
 * Render sets RENDER_EXTERNAL_URL itself; anywhere else this does nothing.
 * One service that is always on uses at most 744 of the 750 free hours a month.
 */
function keepAwake(url = process.env.RENDER_EXTERNAL_URL, intervalMs = TEN_MINUTES) {
    if (!url) return undefined;
    console.log(`Keeping ${url} awake`);
    return setInterval(async () => {
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
            await res.arrayBuffer();
            if (!res.ok) console.error("Keep-awake visit answered", res.status);
        } catch (err) {
            console.error("Keep-awake visit failed:", err.message); // the next one tries again
        }
    }, intervalMs);
}

module.exports = { keepAwake };
