const assert = require("node:assert/strict");
const {test} = require("node:test");
const vm = require("node:vm");
const scene = require("node:fs").readFileSync(require.resolve("../assets/js/scene.js"), "utf8");

const tile = x => ({tileID: {canonical: {z: 12, x, y: 1800}}, uses: 1, state: "errored"});
function setup(t) {
    t.mock.timers.enable({apis: ["Date", "setTimeout"]});
    const create = vm.runInNewContext(scene + "\nbaseTileRecovery", {Date, setTimeout, clearTimeout});
    const events = {}, calls = [], gl = {
        on: (name, fn) => events[name] = fn,
        isMoving: () => gl.moving,
        refreshTiles: (id, coords) => calls.push([id, ...coords])
    };
    const recovery = create(gl, {
        enabled: () => true,
        notify: retry => gl.retry = retry,
        clear: () => gl.retry = null
    });
    events.moveend = recovery.resume;
    return {gl, events, calls, recovery, tick: ms => t.mock.timers.tick(ms)};
}

test("Chỉ tải lại ô lỗi hai lần, sau đó đợi người dùng thử lại", t => {
    const {gl, events, calls, recovery, tick} = setup(t);
    const a = tile(1), b = tile(2), target = ["base", a.tileID.canonical];
    recovery.failed({tile: a});
    recovery.failed({tile: b});
    events.sourcedata({sourceId: "base", tile: {...b, state: "loaded"}});
    events.sourcedata({sourceId: "wms", tile: {...a, state: "loaded"}});
    tick(649);
    assert.deepEqual(calls, []);
    tick(1);
    assert.deepEqual(calls, [target]);
    recovery.failed({tile: a});
    tick(1799);
    assert.equal(calls.length, 1);
    tick(1);
    recovery.failed({tile: a});
    tick(60000);
    assert.deepEqual(calls, [target, target]);
    gl.retry();
    assert.deepEqual(calls, [target, target, target]);
    assert.equal(gl.retry, null);
    events.sourcedata({sourceId: "base", tile: {...a, state: "loaded"}});
    recovery.retry();
    assert.equal(calls.length, 3);
});

test("Bỏ qua ô đã hủy, ngoài khung nhìn hoặc không tồn tại", t => {
    const {calls, recovery, tick} = setup(t);
    const a = tile(1), b = tile(2);
    recovery.failed({tile: a});
    recovery.failed({tile: b});
    recovery.failed({tile: tile(3), error: {name: "AbortError"}});
    recovery.failed({tile: tile(4), error: {status: 404}});
    a.aborted = true;
    b.uses = 0;
    tick(10000);
    recovery.retry();
    assert.deepEqual(calls, []);
});

test("Chờ moveend và xóa hàng đợi khi đổi nền", t => {
    const {gl, events, calls, recovery, tick} = setup(t);
    const a = tile(1);
    recovery.failed({tile: a});
    gl.moving = true;
    tick(1000);
    assert.deepEqual(calls, []);
    gl.moving = false;
    events.moveend();
    assert.deepEqual(calls, [["base", a.tileID.canonical]]);
    recovery.failed({tile: a});
    recovery.failed({tile: tile(2), error: {status: 429}});
    assert.equal(typeof gl.retry, "function");
    recovery.reset();
    tick(10000);
    recovery.retry();
    assert.equal(gl.retry, null);
    assert.equal(calls.length, 1);
});

test("Không vẽ ô chưa có ảnh trong khi tải lại", t => {
    const {gl, recovery, tick} = setup(t);
    const empty = tile(1), cached = {...tile(2), texture: {}};
    gl.refreshTiles = () => { empty.state = cached.state = "expired"; };
    recovery.failed({tile: empty});
    recovery.failed({tile: cached});
    tick(650);
    assert.equal(empty.state, "loading");
    assert.equal(cached.state, "expired");
});

test("Thử lại sau khi dừng di chuyển, bỏ các ô MapLibre đã hủy", t => {
    const {gl, events, calls, recovery} = setup(t);
    const a = tile(1), b = tile(2);
    for (const item of [a, b]) recovery.failed({tile: item, error: {status: 429}});
    gl.moving = true;
    gl.retry();
    events.sourcedataabort({sourceId: "base", tile: a});
    assert.equal(calls.length, 0);
    gl.moving = false;
    events.moveend();
    assert.deepEqual(calls, [["base", b.tileID.canonical]]);
});
