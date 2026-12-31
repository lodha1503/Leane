const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { keepAwake } = require("../src/services/keepAwake");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("visits its own address again and again, also after a failed visit", async () => {
    let visits = 0;
    const server = http.createServer((req, res) => {
        visits++;
        if (visits === 1) return req.socket.destroy();
        res.end("ok");
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const timer = keepAwake(`http://127.0.0.1:${server.address().port}`, 40);
    for (let i = 0; i < 50 && visits < 3; i++) await wait(40);
    clearInterval(timer);
    assert.ok(visits >= 3, `only ${visits} visits`);
    await wait(80);
    const after = visits;
    await wait(120);
    assert.equal(visits, after, "still visiting after it was stopped");
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
});

test("does nothing without a public address", () => {
    assert.equal(keepAwake(""), undefined);
});
