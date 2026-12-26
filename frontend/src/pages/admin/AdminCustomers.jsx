import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { Button, Dialog, Empty, ErrorState, Field, Loading, Status, useToast } from "../../components/ui";
import { date, money, orderNumber, plural } from "../../format";
import { Pager, useAdminAction } from "./shared";

const VIEWS = [["", "Newest"], ["spent", "Spent the most"], ["admin", "Admins"]];

const Tags = ({ customer: c }) => (
    <>
        {c.role === "admin" && <span className="status status-good">Admin</span>}
        {c.isBlocked && <span className="status status-bad">Blocked</span>}
    </>
);

export default function AdminCustomers() {
    const [params, setParams] = useSearchParams();
    const openId = params.get("customer");
    const [view, setView] = useState("");
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [q, setQ] = useState("");
    useEffect(() => {
        const timer = setTimeout(() => { setQ(search); setPage(1); }, 350);
        return () => clearTimeout(timer);
    }, [search]);
    const { data, error, isPending, refetch } = useQuery({
        queryKey: ["admin", "customers", view, q, page],
        queryFn: () => api.get(`/admin/customers?page=${page}&q=${encodeURIComponent(q)}${view === "admin" ? "&role=admin" : `&sort=${view}`}`),
        placeholderData: keepPreviousData
    });
    return (
        <>
            <div className="page-head"><h1>Customers</h1></div>
            <div className="tools"><Field label="Search" type="search" inputMode="numeric" placeholder="Mobile number" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <div className="chips" role="group" aria-label="Show">
                {VIEWS.map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => { setView(key); setPage(1); }}>{label}</button>)}
            </div>
            {isPending ? <Loading /> : error && !data ? <ErrorState error={error} onRetry={refetch} /> : !data.customers.length ? <Empty title="No customers found" /> : (
                <>
                    <p className="muted">{data.total === 1 ? "1 person" : `${data.total} people`}</p>
                    <div className="table-scroll">
                        <table>
                            <thead><tr><th>Mobile</th><th>Name</th><th className="num">Orders</th><th className="num">Spent</th><th className="num">Returned</th><th>Last order</th><th>Joined</th></tr></thead>
                            <tbody>
                                {data.customers.map((c) => (
                                    <tr key={c._id}>
                                        <td><button type="button" className="link" onClick={() => setParams({ customer: c._id })}>{c.phone}</button> <Tags customer={c} /></td>
                                        <td>{c.name}</td><td className="num">{c.orders}</td><td className="num">{money(c.spent)}</td><td className="num">{c.returned}</td>
                                        <td>{c.lastOrderAt ? date(c.lastOrderAt) : "None"}</td><td>{c.createdAt ? date(c.createdAt) : ""}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pager page={page} total={data.total} onPage={setPage} />
                </>
            )}
            <Dialog wide open={!!openId} onClose={() => setParams({}, { replace: true })} title="Customer">
                {openId && <CustomerDetails key={openId} id={openId} />}
            </Dialog>
        </>
    );
}

function CustomerDetails({ id }) {
    const toast = useToast();
    const { user } = useAuth();
    const [confirm, setConfirm] = useState(false);
    const { data, error, isPending, refetch } = useQuery({ queryKey: ["admin", "customers", "one", id], queryFn: () => api.get(`/admin/customers/${id}`) });
    const update = useAdminAction((changes) => api.patch(`/admin/customers/${id}`, changes), () => { setConfirm(false); toast("Saved"); });
    if (isPending) return <Loading />;
    if (error) return <ErrorState error={error} onRetry={refetch} />;
    const c = data.customer;
    const isAdmin = c.role === "admin";
    return (
        <>
            <p><strong>+91 {c.phone}</strong> {c.name} <Tags customer={c} /></p>
            <dl className="facts">
                <div><dt>Orders</dt><dd>{c.orders}</dd></div>
                <div><dt>Spent</dt><dd>{money(c.spent)}</dd></div>
                <div><dt>Parcels returned</dt><dd>{c.returned}</dd></div>
            </dl>
            {user._id === id ? <p className="muted">This is you. Another admin has to change your access.</p> : confirm ? (
                <section>
                    <p>{isAdmin ? "They will lose access to this admin portal." : "Admins can see every order, change prices, give refunds and add other admins."}</p>
                    <div className="actions">
                        <Button busy={update.isPending} onClick={() => update.mutate({ role: isAdmin ? "user" : "admin" })}>{isAdmin ? "Remove admin" : "Make admin"}</Button>
                        <Button variant="secondary" onClick={() => setConfirm(false)}>Go back</Button>
                    </div>
                </section>
            ) : (
                <div className="actions">
                    <Button variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ isBlocked: !c.isBlocked })}>{c.isBlocked ? "Allow orders again" : "Block from ordering"}</Button>
                    <Button variant="secondary" onClick={() => setConfirm(true)}>{isAdmin ? "Remove admin" : "Make admin"}</Button>
                </div>
            )}
            <section>
                <h3>{plural(data.orders.length, "order")}</h3>
                <ul className="simple-list">
                    {data.orders.map((o) => <li key={o._id}><span><Link to={`/admin/orders?order=${o._id}`}>{orderNumber(o)}</Link><span className="muted">{date(o.createdAt)}</span></span><span><Status order={o} /> <strong>{money(o.total)}</strong></span></li>)}
                </ul>
            </section>
        </>
    );
}
