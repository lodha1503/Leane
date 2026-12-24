import { token } from "../api";
import { useAuth } from "../auth";
import { Button, ErrorState, Loading } from "../components/ui";
import { useTitle } from "../hooks";
import { date } from "../format";

export default function Account() {
    useTitle("Account");
    const { user, me } = useAuth();
    // A full reload, so nothing of this customer stays in memory.
    const logOut = () => { token.clear(); window.location.assign("/"); };
    if (me.error) return <ErrorState error={me.error} onRetry={me.refetch} />;
    if (!user) return <Loading />;
    return (
        <section className="narrow">
            <h1>Account</h1>
            <dl className="facts">
                {user.name && <div><dt>Name</dt><dd>{user.name}</dd></div>}
                <div><dt>Mobile number</dt><dd>+91 {user.phone}</dd></div>
                {user.createdAt && <div><dt>Customer since</dt><dd>{date(user.createdAt)}</dd></div>}
            </dl>
            <div className="actions">
                <Button to="/orders" variant="secondary">Your orders</Button>
                {user.role === "admin" && <Button to="/admin" variant="secondary">Admin</Button>}
                <Button variant="quiet" onClick={logOut}>Log out</Button>
            </div>
        </section>
    );
}
