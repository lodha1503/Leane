export const Nutrition = ({ pack }) => (
    <table className="nutrition">
        <caption>Nutrition per 60 g bar, approximate</caption>
        <tbody>
            {pack.nutrition.map(([label, value, sub]) => (
                <tr key={label} className={sub ? "sub" : ""}><th scope="row">{label}</th><td>{value}</td></tr>
            ))}
        </tbody>
    </table>
);
