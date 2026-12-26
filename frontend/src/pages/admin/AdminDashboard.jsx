import { useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import { poll } from "../../live";
import { ErrorState, Loading, Status } from "../../components/ui";
import { METHOD_LABEL, dateTime, money, orderNumber, packLabel, plural } from "../../format";
import { useTodo } from "./shared";

const RANGES = [[7, "7 days"], [30, "30 days"], [90, "90 days"]];
const shortDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (day) => shortDay.format(new Date(day));

export default function AdminDashboard() {
    const [days, setDays] = useState(30);
    const todo = useTodo();
    const sales = useQuery({
        queryKey: ["admin", "sales", days],
        queryFn: () => api.get(`/admin/sales?days=${days}`),
        placeholderData: keepPreviousData,
        refetchInterval: () => poll(60_000)
    });
    const recent = useQuery({ queryKey: ["admin", "orders", "recent"], queryFn: () => api.get("/admin/orders"), refetchInterval: () => poll(60_000) });
    const error = todo.error || sales.error || recent.error;
    if (error && !(todo.data && sales.data && recent.data)) {
        return <ErrorState error={error} onRetry={() => Promise.all([todo.refetch(), sales.refetch(), recent.refetch()])} />;
    }
    if (!todo.data || !sales.data || !recent.data) return <Loading />;
    const t = todo.data, s = sales.data;
    const average = (x) => (x.orders ? x.sales / x.orders : 0);

    return (
        <div className="stack-lg">
            <section>
                <div className="page-head"><h1>Dashboard</h1></div>
                <ul className="todo" aria-label="To do">
                    <Todo to="/admin/orders?view=TO_SHIP" value={t.toShip} label="Orders to ship" act={t.toShip > 0} />
                    <Todo to="/admin/orders?view=COD_DUE" value={money(t.cashToCollect.sales)} label={`Cash to collect, ${plural(t.cashToCollect.orders, "order")}`} />
                    <Todo to="/admin/orders?view=UNPAID" value={t.unpaid} label="Waiting for payment" />
                    <Todo to="/admin/orders?view=REFUND_ISSUES" value={t.refundIssues} label="Refunds with a problem" bad={t.refundIssues > 0} />
                </ul>
            </section>

            <section className="stack-lg">
                <div className="page-head">
                    <h2>Sales</h2>
                    <div className="chips" role="group" aria-label="Period">
                        {RANGES.map(([n, label]) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>{label}</button>)}
                    </div>
                </div>
                <dl className="stats">
                    <Stat label="Sales" value={money(s.total.sales)} now={s.total.sales} before={s.previous.sales} />
                    <Stat label="Orders" value={s.total.orders} now={s.total.orders} before={s.previous.orders} />
                    <Stat label="Average order" value={money(average(s.total))} now={average(s.total)} before={average(s.previous)} />
                    <Stat label="New customers" value={s.newCustomers} />
                </dl>
                <DailyChart daily={s.daily} />
            </section>

            <div className="panels">
                <Bars title="Best sellers" empty="Nothing sold in this period." rows={s.products.map((p) => ({ key: p._id, label: p.name, note: plural(p.bars, "bar"), value: p.sales }))} />
                <Bars title="How customers pay" empty="Nothing sold in this period." rows={s.methods.map((m) => ({ key: m.method, label: METHOD_LABEL[m.method] || m.method, note: plural(m.orders, "order"), value: m.sales }))} />
            </div>
            <div className="panels">
                <section>
                    <h2>Latest orders</h2>
                    {!recent.data.orders.length ? <p className="muted">No orders yet.</p> : (
                        <ul className="simple-list">
                            {recent.data.orders.slice(0, 6).map((o) => (
                                <li key={o._id}>
                                    <span><Link to={`/admin/orders?order=${o._id}`}>{orderNumber(o)}</Link><span className="muted">{o.shippingAddress?.name || o.user?.phone}, {dateTime(o.createdAt)}</span></span>
                                    <span><Status order={o} /> <strong>{money(o.total)}</strong></span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
                <section>
                    <h2>Running low</h2>
                    {!t.lowStock.length ? <p className="muted">Every pack is well stocked.</p> : (
                        <ul className="simple-list">
                            {t.lowStock.slice(0, 8).map((v) => (
                                <li key={`${v.product}${v.packSize}`}>
                                    <span><Link to={`/admin/products?edit=${v.product}`}>{v.name}</Link><span className="muted">{packLabel(v.packSize)}</span></span>
                                    <strong className={v.stock ? "" : "stock-none"}>{v.stock ? `${v.stock} left` : "Sold out"}</strong>
                                </li>
                            ))}
                        </ul>
                    )}
                    {t.lowStock.length > 8 && <p><Link to="/admin/products">And {t.lowStock.length - 8} more</Link></p>}
                </section>
            </div>
        </div>
    );
}

const Todo = ({ to, value, label, act, bad }) => (
    <li><Link to={to} className={bad ? "todo-bad" : act ? "todo-act" : ""}><strong>{value}</strong><span>{label}</span></Link></li>
);

function Stat({ label, value, now, before }) {
    let note = null;
    if (before !== undefined) {
        const change = before ? Math.round(((now - before) / before) * 100) : 0;
        note = !before ? "Nothing in the period before" : change === 0 ? "Same as the period before" : `${Math.abs(change)}% ${change > 0 ? "up" : "down"} on the period before`;
    }
    return <div><dt>{label}</dt><dd>{value}{note && <small>{note}</small>}</dd></div>;
}

// The smallest round step (1, 2 or 5 times a power of ten) that needs at most 4 lines.
function ticks(max) {
    const power = 10 ** Math.floor(Math.log10(Math.max(max, 1) / 4));
    const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n * 4 >= Math.max(max, 1));
    return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}

function DailyChart({ daily }) {
    const [at, setAt] = useState(null);
    const lines = ticks(Math.max(...daily.map((d) => d.sales)));
    const top = lines.at(-1);
    const tip = daily[at];
    const middle = daily[Math.floor((daily.length - 1) / 2)];
    return (
        <figure className="chart">
            <figcaption className="chart-title"><strong>Sales per day</strong></figcaption>
            <div className="plot" onPointerLeave={() => setAt(null)}>
                {lines.map((v) => <div key={v} className="gridline" style={{ bottom: `${(v / top) * 100}%` }}><span>{money(v)}</span></div>)}
                <div className="columns" aria-hidden="true">
                    {daily.map((d, i) => (
                        <div key={d.day} onPointerEnter={() => setAt(i)}>{d.sales > 0 && <i style={{ height: `${(d.sales / top) * 100}%` }} />}</div>
                    ))}
                </div>
                {tip && (
                    <div className="tip" style={{ left: `clamp(3.5rem, ${((at + 0.5) / daily.length) * 100}%, calc(100% - 3.5rem))` }}>
                        <strong>{money(tip.sales)}</strong><span>{dayLabel(tip.day)}, {plural(tip.orders, "order")}</span>
                    </div>
                )}
            </div>
            <div className="x-labels" aria-hidden="true">{[daily[0], middle, daily.at(-1)].map((d) => <span key={d.day}>{dayLabel(d.day)}</span>)}</div>
            <details>
                <summary>Show as a table</summary>
                <div><table>
                    <thead><tr><th>Day</th><th className="num">Orders</th><th className="num">Sales</th></tr></thead>
                    <tbody>{[...daily].reverse().map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td className="num">{d.orders}</td><td className="num">{money(d.sales)}</td></tr>)}</tbody>
                </table></div>
            </details>
        </figure>
    );
}

function Bars({ title, rows, empty }) {
    const most = Math.max(...rows.map((r) => r.value), 1);
    return (
        <section>
            <h2>{title}</h2>
            {!rows.length ? <p className="muted">{empty}</p> : (
                <ul className="bars">
                    {rows.map((r) => (
                        <li key={r.key}>
                            <div><span>{r.label} <span className="muted">{r.note}</span></span><strong>{money(r.value)}</strong></div>
                            <i style={{ width: `${(r.value / most) * 100}%` }} />
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
