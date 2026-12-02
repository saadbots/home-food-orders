// BACKEND: Express API + SQLite database. All data is saved in ./data/grocery.db
import express from "express";
import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";

fs.mkdirSync("data", { recursive: true });
const DB_PATH = path.resolve("data", "grocery.db");
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON");
const tx = (fn: () => void) => {
  db.exec("BEGIN");
  try { fn(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
};

db.exec(`
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, supplier TEXT,
  price REAL NOT NULL CHECK(price >= 0), stock INTEGER NOT NULL CHECK(stock >= 0));
CREATE TABLE IF NOT EXISTS list_items(
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
  required TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1 CHECK(qty BETWEEN 1 AND 99),
  selected INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cart_items(
  product_id INTEGER PRIMARY KEY REFERENCES products(id), qty INTEGER NOT NULL);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, total REAL NOT NULL, status TEXT NOT NULL DEFAULT 'placed',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS order_lines(
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  name TEXT NOT NULL, price REAL NOT NULL, qty INTEGER NOT NULL);
`);

try { db.exec("ALTER TABLE order_lines ADD COLUMN product_id INTEGER"); } catch { /* column already exists */ }

if (!db.prepare("SELECT 1 FROM products").get()) {
  const seed: [string, string, string, number, number, number][] = [
    ["Rolled oats", "Home Made Food", "700 g", 4.25, 40, 1],
    ["Red lentils", "Home Made Food", "500 g", 3.8, 25, 1],
    ["Brown rice", "Home Made Food", "1.4 kg", 5.9, 30, 1],
    ["Seasonal vegetable mix", "Home Made Food", "3.5 kg", 12.5, 15, 1],
    ["Fresh coriander", "No supplier stock", "2 bunches", 1.2, 0, 0],
    ["Coconut milk", "Home Made Food", "400 ml", 2.4, 6, 0],
  ];
  tx(() => {
    for (const [name, sup, req, price, stock, sel] of seed) {
      const id = db.prepare("INSERT INTO products(name,supplier,price,stock) VALUES(?,?,?,?)")
        .run(name, sup, price, stock).lastInsertRowid;
      db.prepare("INSERT INTO list_items(product_id,required,selected) VALUES(?,?,?)").run(id, req, sel);
    }
  });
}

const app = express();
app.use(express.json());

const LIST_SQL = `SELECT l.id, p.name, p.supplier, l.required, l.qty, l.selected, p.price, p.stock
  FROM list_items l JOIN products p ON p.id = l.product_id WHERE l.removed = 0 ORDER BY l.id`;

app.get(["/api/list", "/api/grocery-list"], (_q, r) => r.json(db.prepare(LIST_SQL).all()));

// "Grocery at a glance": COUNT and SUM done by the database
app.get("/api/list/summary", (_q, r) => {
  r.json(db.prepare(`SELECT COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN l.selected = 1 AND p.stock > 0 THEN 1 ELSE 0 END), 0) AS ticked,
      COALESCE(SUM(CASE WHEN p.stock = 0 THEN 1 ELSE 0 END), 0) AS unavailable,
      COALESCE(SUM(CASE WHEN l.selected = 1 AND p.stock > 0 THEN p.price * l.qty ELSE 0 END), 0) AS estimated
    FROM list_items l JOIN products p ON p.id = l.product_id WHERE l.removed = 0`).get());
});

// Low-stock bell: list items that are unavailable or have only a few left
app.get("/api/alerts", (_q, r) => {
  r.json(db.prepare(`SELECT p.id, p.name, p.stock FROM products p
    JOIN list_items l ON l.product_id = p.id WHERE l.removed = 0 AND p.stock <= 10 ORDER BY p.stock, p.name`).all());
});

app.patch("/api/list/:id", (q, r) => {
  const { qty, selected } = q.body;
  if (qty !== undefined) {
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) return r.status(400).json({ error: "Quantity must be 1-99" });
    db.prepare("UPDATE list_items SET qty = ? WHERE id = ?").run(qty, q.params.id);
  }
  if (selected !== undefined)
    db.prepare(`UPDATE list_items SET selected = ? WHERE id = ?
      AND product_id IN (SELECT id FROM products WHERE stock > 0)`).run(selected ? 1 : 0, q.params.id);
  r.json({ ok: true });
});

app.delete("/api/list/:id", (q, r) => {
  db.prepare("DELETE FROM cart_items WHERE product_id = (SELECT product_id FROM list_items WHERE id = ?)").run(q.params.id);
  db.prepare("UPDATE list_items SET removed = 1, selected = 0 WHERE id = ?").run(q.params.id);
  r.json({ ok: true });
});

app.post("/api/list/select", (q, r) => {
  if (q.body.all)
    db.prepare("UPDATE list_items SET selected = 1 WHERE removed = 0 AND product_id IN (SELECT id FROM products WHERE stock > 0)").run();
  else db.prepare("UPDATE list_items SET selected = 0").run();
  r.json({ ok: true });
});

app.post("/api/list", (q, r) => {
  const { name, supplier, required, price, stock } = q.body;
  if (!String(name ?? "").trim() || !String(required ?? "").trim()) return r.status(400).json({ error: "Name and amount are required" });
  if (!(Number(price) >= 0) || !(Number.isInteger(Number(stock)) && Number(stock) >= 0))
    return r.status(400).json({ error: "Price must be >= 0 and stock a whole number >= 0" });
  const nm = String(name).trim();
  const found = db.prepare("SELECT id FROM products WHERE lower(name) = lower(?)").get(nm) as { id: number } | undefined;
  if (found) {   // same product name already exists: reuse it instead of creating a duplicate
    const item = db.prepare("SELECT id, removed FROM list_items WHERE product_id = ?").get(found.id) as { id: number; removed: number } | undefined;
    if (item && !item.removed) return r.status(400).json({ error: `${nm} is already on the list` });
    if (item) db.prepare("UPDATE list_items SET removed = 0, required = ? WHERE id = ?").run(String(required).trim(), item.id);
    else db.prepare("INSERT INTO list_items(product_id, required) VALUES(?,?)").run(found.id, String(required).trim());
    return r.json({ ok: true });
  }
  tx(() => {
    const id = db.prepare("INSERT INTO products(name,supplier,price,stock) VALUES(?,?,?,?)")
      .run(String(name).trim(), String(supplier || "Home Made Food"), Number(price), Number(stock)).lastInsertRowid;
    db.prepare("INSERT INTO list_items(product_id,required) VALUES(?,?)").run(id, String(required).trim());
  });
  r.json({ ok: true });
});

app.post("/api/cart/add", (q, r) => {
  db.prepare(`INSERT INTO cart_items(product_id, qty)
    SELECT l.product_id, l.qty FROM list_items l JOIN products p ON p.id = l.product_id
    WHERE l.removed = 0 AND p.stock > 0 ${q.body.onlySelected ? "AND l.selected = 1" : ""}
    ON CONFLICT(product_id) DO UPDATE SET qty = excluded.qty`).run();
  r.json({ ok: true });
});

app.get("/api/cart", (_q, r) =>
  r.json(db.prepare(`SELECT p.id, p.name, p.price, c.qty, ROUND(p.price * c.qty, 2) AS total
    FROM cart_items c JOIN products p ON p.id = c.product_id`).all()));

app.patch("/api/cart/:productId", (q, r) => {
  const qty = q.body.qty;
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) return r.status(400).json({ error: "Quantity must be 1-99" });
  const p = db.prepare("SELECT stock FROM products WHERE id = ?").get(q.params.productId) as { stock: number } | undefined;
  if (!p || qty > p.stock) return r.status(400).json({ error: `Only ${p?.stock ?? 0} in stock` });
  db.prepare("UPDATE cart_items SET qty = ? WHERE product_id = ?").run(qty, q.params.productId);
  r.json({ ok: true });
});

app.delete("/api/cart/:productId", (q, r) => {
  db.prepare("DELETE FROM cart_items WHERE product_id = ?").run(q.params.productId);
  r.json({ ok: true });
});

app.delete("/api/cart", (_q, r) => {
  db.prepare("DELETE FROM cart_items").run();
  r.json({ ok: true });
});

// Feature: checkout. Cart -> saved order, stock reduced, cart cleared.
app.post("/api/orders", (_q, r) => {
  const cart = db.prepare(`SELECT p.id, p.name, p.price, p.stock, c.qty
    FROM cart_items c JOIN products p ON p.id = c.product_id`).all() as unknown as
    { id: number; name: string; price: number; stock: number; qty: number }[];
  if (cart.length === 0) return r.status(400).json({ error: "Cart is empty" });
  const short = cart.find(i => i.qty > i.stock);
  if (short) return r.status(400).json({ error: `Not enough stock for ${short.name} (only ${short.stock} left)` });
  const total = Math.round(cart.reduce((n, i) => n + i.price * i.qty, 0) * 100) / 100;
  tx(() => {
    const oid = db.prepare("INSERT INTO orders(total) VALUES(?)").run(total).lastInsertRowid;
    for (const i of cart) {
      db.prepare("INSERT INTO order_lines(order_id, name, price, qty, product_id) VALUES(?,?,?,?,?)").run(oid, i.name, i.price, i.qty, i.id);
      db.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").run(i.qty, i.id);
    }
    db.exec("DELETE FROM cart_items");
  });
  r.json({ ok: true });
});

app.get("/api/orders", (q, r) => {
  const text = String(q.query.search ?? "").trim().toLowerCase();
  const st = String(q.query.status ?? "all");
  let orders = db.prepare("SELECT * FROM orders ORDER BY id DESC").all() as any[];
  for (const o of orders)
    o.lines = db.prepare("SELECT name, price, qty FROM order_lines WHERE order_id = ?").all(o.id);
  orders = orders.filter(o => (st === "all" || o.status === st) &&
    (!text || String(o.id).includes(text) || o.lines.some((l: any) => l.name.toLowerCase().includes(text))));
  r.json(orders);
});

// Dashboard cards
app.get("/api/orders/summary", (_q, r) => {
  const n = (sql: string) => (db.prepare(sql).get() as any).n as number;
  r.json({
    total: n("SELECT COUNT(*) AS n FROM orders"),
    pending: n("SELECT COUNT(*) AS n FROM orders WHERE status IN ('placed','confirmed','packed')"),
    delivered: n("SELECT COUNT(*) AS n FROM orders WHERE status = 'delivered'"),
    spent: n("SELECT COALESCE(SUM(total), 0) AS n FROM orders WHERE status <> 'cancelled'"),
  });
});

// Status workflow: placed -> confirmed -> packed -> delivered
const NEXT_STATUS: Record<string, string> = { placed: "confirmed", confirmed: "packed", packed: "delivered" };
app.post("/api/orders/:id/advance", (q, r) => {
  const o = db.prepare("SELECT status FROM orders WHERE id = ?").get(q.params.id) as { status: string } | undefined;
  if (!o) return r.status(404).json({ error: "Order not found" });
  if (!NEXT_STATUS[o.status]) return r.status(400).json({ error: "This order cannot move forward" });
  db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(NEXT_STATUS[o.status], q.params.id);
  r.json({ ok: true });
});

// Cancel (only Placed or Confirmed) and give the stock back
app.post("/api/orders/:id/cancel", (q, r) => {
  const o = db.prepare("SELECT status FROM orders WHERE id = ?").get(q.params.id) as { status: string } | undefined;
  if (!o) return r.status(404).json({ error: "Order not found" });
  if (!["placed", "confirmed"].includes(o.status))
    return r.status(400).json({ error: "Only Placed or Confirmed orders can be cancelled" });
  tx(() => {
    const lines = db.prepare("SELECT product_id, qty FROM order_lines WHERE order_id = ?").all(q.params.id) as unknown as
      { product_id: number | null; qty: number }[];
    for (const l of lines)
      if (l.product_id) db.prepare("UPDATE products SET stock = stock + ? WHERE id = ?").run(l.qty, l.product_id);
    db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").run(q.params.id);
  });
  r.json({ ok: true });
});

app.get("/api/db", (_q, r) => {
  const tables: Record<string, unknown[]> = {};
  for (const t of ["products", "list_items", "cart_items", "orders", "order_lines"]) tables[t] = db.prepare(`SELECT * FROM ${t}`).all();
  r.json({ path: DB_PATH, size: fs.statSync(DB_PATH).size, tables });
});

app.listen(3001, () => console.log("API running on http://localhost:3001  |  DB file:", DB_PATH));
