// FRONTEND: React + TypeScript. Talks to the backend with fetch("/api/...")
import { useEffect, useState } from "react";

type Item = { id: number; name: string; supplier: string; required: string; qty: number; selected: number; price: number; stock: number };
type CartRow = { id: number; name: string; price: number; qty: number; total: number };
type Order = { id: number; total: number; status: string; created_at: string; lines: { name: string; price: number; qty: number }[] };
type Db = { path: string; size: number; tables: Record<string, Record<string, unknown>[]> };

async function api(url: string, method = "GET", body?: unknown) {
  const res = await fetch("/api" + url, {
    method, headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Request failed");
  return data;
}

const avail = (s: number): [string, string] =>
  s === 0 ? ["Unavailable", "bad"] : s <= 10 ? [`Only ${s} left`, "warn"] : ["In stock", "ok"];

const NEXT_LABEL: Record<string, string> = { placed: "Confirm order", confirmed: "Mark packed", packed: "Mark delivered" };

export default function App() {
  const [tab, setTab] = useState<"list" | "cart" | "orders" | "db">("list");
  const [items, setItems] = useState<Item[]>([]);
  const [cart, setCart] = useState<CartRow[]>([]);
  const [db, setDb] = useState<Db | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [gl, setGl] = useState<any>({});
  const [alerts, setAlerts] = useState<any[]>([]);
  const [bell, setBell] = useState(false);
  const [oq, setOq] = useState("");
  const [ostatus, setOstatus] = useState("all");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [err, setErr] = useState("");
  const [f, setF] = useState({ name: "", supplier: "", required: "", price: "", stock: "" });

  const load = async () => {
    try {
      setItems(await api("/list")); setCart(await api("/cart")); setDb(await api("/db")); setOrders(await api(`/orders?search=${encodeURIComponent(oq)}&status=${ostatus}`)); setSummary(await api("/orders/summary")); setGl(await api("/list/summary")); setAlerts(await api("/alerts"));
    } catch { setErr("Cannot reach the backend. Is 'npm run dev' running?"); }
  };
  useEffect(() => { load(); }, [oq, ostatus]);

  const run = async (url: string, method?: string, body?: unknown, goCart = false) => {
    try { setErr(""); await api(url, method, body); await load(); if (goCart) setTab("cart"); }
    catch (e) { setErr((e as Error).message); }
  };

  const shown = items.filter(i =>
    (i.name + " " + i.supplier).toLowerCase().includes(q.toLowerCase()) &&
    (filter === "all" || (filter === "unavailable" ? i.stock === 0 : filter === "low" ? i.stock > 0 && i.stock <= 10
      : filter === "ticked" ? !!i.selected : i.stock > 10)));

  const placeOrder = async () => {
    try { setErr(""); await api("/orders", "POST"); await load(); setTab("orders"); }
    catch (e) { setErr((e as Error).message); }
  };

  const total = items.filter(i => i.selected && i.stock > 0).reduce((s, i) => s + i.price * i.qty, 0);
  const cartTotal = cart.reduce((s, c) => s + c.total, 0);

  const addIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    await run("/list", "POST", { ...f, price: Number(f.price), stock: Number(f.stock) });
    setF({ name: "", supplier: "", required: "", price: "", stock: "" });
  };

  return (
    <>
      <nav>
        <b>H</b><strong>Home Made Food</strong><span className="sp" />
        <span className="badge warn">{summary.pending ?? 0} pending orders</span>
        <span style={{ position: "relative" }}>
          <button className="btn" onClick={() => setBell(!bell)}>🔔 {alerts.length}</button>
          {bell && (
            <div className="info" style={{ position: "absolute", right: 0, top: 42, width: 270, zIndex: 5, boxShadow: "0 4px 14px #0003" }}>
              <b>Stock alerts</b>
              {alerts.length === 0 && <div>All items are well stocked.</div>}
              {alerts.map(x => <div key={x.id}>{x.name}: {x.stock === 0 ? "Unavailable" : `Only ${x.stock} left`}</div>)}
            </div>
          )}
        </span>
        <a className={tab === "list" ? "on" : ""} onClick={() => setTab("list")}>Grocery list</a>
        <a className={tab === "cart" ? "on" : ""} onClick={() => setTab("cart")}>Cart ({cart.length})</a>
        <a className={tab === "orders" ? "on" : ""} onClick={() => setTab("orders")}>Orders ({summary.total ?? 0})</a>
        <a className={tab === "db" ? "on" : ""} onClick={() => setTab("db")}>Database</a>
      </nav>
      <main>
        {err && <div className="err">{err}</div>}

        {tab === "list" && (<>
          <div className="top">
            <div>
              <h1>Weekly grocery list</h1>
              <div className="sub">Duplicate ingredients were combined and matched to marketplace products.</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="sub">Estimated selected total</div>
              <div className="tot">৳{total.toFixed(2)}</div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginTop: 18 }}>
            {[{ l: "Total items", v: gl.total ?? 0 }, { l: "Ticked items", v: gl.ticked ?? 0 },
              { l: "Unavailable", v: gl.unavailable ?? 0 }, { l: "Estimated total", v: `৳${Number(gl.estimated ?? 0).toFixed(2)}` }]
              .map(c => <div key={c.l} className="info" style={{ margin: 0 }}><div className="sub">{c.l}</div><div className="tot">{c.v}</div></div>)}
          </div>
          <div className="bar" style={{ justifyContent: "flex-start", marginTop: 18, flexWrap: "wrap" }}>
            <input placeholder="Search ingredient or supplier..." value={q} onChange={e => setQ(e.target.value)}
              style={{ padding: 8, border: "1px solid #ccc", borderRadius: 6, width: 260 }} />
            {[["all", "All"], ["instock", "In stock"], ["low", "Only few left"], ["unavailable", "Unavailable"], ["ticked", "Ticked"]]
              .map(([k, label]) => <button key={k} className={`btn${filter === k ? " p" : ""}`} onClick={() => setFilter(k)}>{label}</button>)}
          </div>
          <table>
            <thead><tr><th>Select</th><th>Ingredient &amp; match</th><th>Required</th><th>Selected qty</th><th>Availability</th><th>Price</th><th>Actions</th></tr></thead>
            <tbody>
              {shown.map(i => {
                const [label, css] = avail(i.stock);
                return (
                  <tr key={i.id}>
                    <td><input type="checkbox" checked={!!i.selected} disabled={i.stock === 0}
                      onChange={e => run(`/list/${i.id}`, "PATCH", { selected: e.target.checked })} /></td>
                    <td><b>{i.name}</b><small>{i.supplier}</small></td>
                    <td>{i.required}</td>
                    <td className="qty">
                      <button onClick={() => i.qty > 1 && run(`/list/${i.id}`, "PATCH", { qty: i.qty - 1 })}>−</button>
                      {" "}{i.qty}{" "}
                      <button onClick={() => i.qty < 99 && run(`/list/${i.id}`, "PATCH", { qty: i.qty + 1 })}>+</button>
                    </td>
                    <td><span className={`badge ${css}`}>{label}</span></td>
                    <td>৳{i.price.toFixed(2)}<small>per unit</small></td>
                    <td><button className="link" onClick={() => run(`/list/${i.id}`, "DELETE")}>Remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="bar">
            <button className="btn" onClick={() => run("/list/select", "POST", { all: true })}>Select all available</button>
            <button className="btn" onClick={() => run("/list/select", "POST", { all: false })}>Clear selection</button>
            <button className="btn p" onClick={() => run("/cart/add", "POST", { onlySelected: true }, true)}>Add Selected Items to Cart</button>
            <button className="btn p" onClick={() => run("/cart/add", "POST", { onlySelected: false }, true)}>Add All Available Items to Cart</button>
          </div>
          <h3>Add an ingredient (saved to the database)</h3>
          <form className="add" onSubmit={addIngredient}>
            <input placeholder="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
            <input placeholder="Supplier" value={f.supplier} onChange={e => setF({ ...f, supplier: e.target.value })} />
            <input placeholder="Amount e.g. 500 g" value={f.required} onChange={e => setF({ ...f, required: e.target.value })} />
            <input placeholder="Price" type="number" step="0.01" value={f.price} onChange={e => setF({ ...f, price: e.target.value })} />
            <input placeholder="Stock" type="number" value={f.stock} onChange={e => setF({ ...f, stock: e.target.value })} />
            <button className="btn p">Add</button>
          </form>
        </>)}

        {tab === "cart" && (<>
          <h1>Your grocery cart</h1>
          <div className="sub">Review the ingredients and quantities added from your weekly grocery list.</div>
          <table>
            <thead><tr><th>Item</th><th>Price</th><th>Qty</th><th>Line total</th><th></th></tr></thead>
            <tbody>
              {cart.map(c => <tr key={c.id}><td>{c.name}</td><td>৳{c.price.toFixed(2)}</td><td className="qty">
                  <button onClick={() => c.qty > 1 && run(`/cart/${c.id}`, "PATCH", { qty: c.qty - 1 })}>−</button>
                  {" "}{c.qty}{" "}
                  <button onClick={() => run(`/cart/${c.id}`, "PATCH", { qty: c.qty + 1 })}>+</button>
                </td><td>৳{c.total.toFixed(2)}</td><td><button className="link" onClick={() => run(`/cart/${c.id}`, "DELETE")}>Remove</button></td></tr>)}
              {cart.length === 0 && <tr><td colSpan={5}>Cart is empty.</td></tr>}
            </tbody>
          </table>
          <div className="bar" style={{ alignItems: "center" }}>
            <button className="btn" onClick={() => run("/cart", "DELETE")}>Clear cart</button>
            <button className="btn p" disabled={cart.length === 0} onClick={placeOrder}>Place order</button>
            <div className="tot">Total ৳{cartTotal.toFixed(2)}</div>
          </div>
        </>)}

        {tab === "orders" && (<>
          <h1>Orders dashboard</h1>
          <div className="sub">Track and manage the orders placed from your cart.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginTop: 16 }}>
            {[{ l: "Total orders", v: summary.total ?? 0 }, { l: "Pending", v: summary.pending ?? 0 },
              { l: "Delivered", v: summary.delivered ?? 0 }, { l: "Total spent", v: `৳${Number(summary.spent ?? 0).toFixed(2)}` }]
              .map(c => <div key={c.l} className="info" style={{ margin: 0 }}><div className="sub">{c.l}</div><div className="tot">{c.v}</div></div>)}
          </div>
          <div className="bar" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
            <input placeholder="Search order # or item..." value={oq} onChange={e => setOq(e.target.value)}
              style={{ padding: 8, border: "1px solid #ccc", borderRadius: 6, width: 240 }} />
            {["all", "placed", "confirmed", "packed", "delivered", "cancelled"].map(s =>
              <button key={s} className={`btn${ostatus === s ? " p" : ""}`} onClick={() => setOstatus(s)}>{s}</button>)}
          </div>
          <table>
            <thead><tr><th>Order</th><th>Placed at</th><th>Items</th><th>Total</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {orders.map(o => (
                <tr key={o.id}>
                  <td><b>#{o.id}</b></td><td>{o.created_at}</td>
                  <td>{o.lines.map(l => `${l.name} ×${l.qty}`).join(", ")}</td>
                  <td>৳{o.total.toFixed(2)}</td>
                  <td><span className={`badge ${o.status === "delivered" ? "ok" : o.status === "cancelled" ? "bad" : "warn"}`}>{o.status}</span></td>
                  <td>
                    {NEXT_LABEL[o.status] && <button className="btn p" onClick={() => run(`/orders/${o.id}/advance`, "POST")}>{NEXT_LABEL[o.status]}</button>}{" "}
                    {["placed", "confirmed"].includes(o.status) && <button className="btn" onClick={() => run(`/orders/${o.id}/cancel`, "POST")}>Cancel</button>}
                  </td>
                </tr>
              ))}
              {orders.length === 0 && <tr><td colSpan={6}>No orders found.</td></tr>}
            </tbody>
          </table>
        </>)}

        {tab === "db" && db && (<>
          <h1>Where the data is stored</h1>
          <div className="info">
            <b>File on disk:</b> <code>{db.path}</code> ({(db.size / 1024).toFixed(1)} KB)<br />
            <b>Flow:</b> React form (<code>src/App.tsx</code>) → <code>fetch("/api/...")</code> → Express (<code>server.ts</code>) → SQL INSERT/UPDATE → <code>data/grocery.db</code> → SELECT → back to this page.<br />
            Stop the server and restart it: your data is still here, because it lives in the file.
          </div>
          {Object.entries(db.tables).map(([name, rows]) => (
            <div key={name}>
              <h3>Table: {name} ({rows.length} rows)</h3>
              <table>
                <thead><tr>{rows[0] && Object.keys(rows[0]).map(k => <th key={k}>{k}</th>)}</tr></thead>
                <tbody>{rows.map((r, n) => <tr key={n}>{Object.values(r).map((v, k) => <td key={k}>{String(v)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          ))}
        </>)}
      </main>
    </>
  );
}
