// Order book and matching for the paper sandbox. Pure. Price-time priority. No external feed; prices are supplied by the caller.
export type Side = "BUY" | "SELL";
export interface Order { id: string; team: string; symbol: string; side: Side; qty: number; limit: number; seq: number; }
export interface Fill { buyId: string; sellId: string; symbol: string; qty: number; price: number; buyer: string; seller: string; }
export interface Book { bids: Order[]; asks: Order[]; nextSeq: number; }
export function emptyBook(): Book { return { bids: [], asks: [], nextSeq: 1 }; }

// Adds an order and matches it against the opposite side. Inputs are not mutated.
export function submit(b: Book, o: Omit<Order, "seq">): { book: Book; fills: Fill[] } {
  if (o.qty <= 0) throw new Error("qty must be positive");
  if (o.limit <= 0) throw new Error("limit must be positive");
  let book: Book = { bids: b.bids.slice(), asks: b.asks.slice(), nextSeq: b.nextSeq + 1 };
  let rem = o.qty;
  const fills: Fill[] = [];
  const opp = o.side === "BUY" ? book.asks : book.bids;
  opp.sort((x, y) => (o.side === "BUY" ? x.limit - y.limit : y.limit - x.limit) || x.seq - y.seq);
  for (let i = 0; i < opp.length && rem > 0; ) {
    const r = opp[i];
    const crosses = o.side === "BUY" ? r.limit <= o.limit : r.limit >= o.limit;
    if (!crosses || r.symbol !== o.symbol) { i++; continue; }
    const q = Math.min(rem, r.qty);
    const price = r.limit;
    const buyer = o.side === "BUY" ? o.team : r.team;
    const seller = o.side === "BUY" ? r.team : o.team;
    fills.push({ buyId: o.side === "BUY" ? o.id : r.id, sellId: o.side === "BUY" ? r.id : o.id, symbol: o.symbol, qty: q, price, buyer, seller });
    rem -= q;
    if (r.qty === q) opp.splice(i, 1); else { opp[i] = { ...r, qty: r.qty - q }; i++; }
  }
  if (rem > 0) {
    const resting: Order = { ...o, qty: rem, seq: b.nextSeq };
    if (o.side === "BUY") book.bids = book.bids.concat([resting]); else book.asks = book.asks.concat([resting]);
  }
  return { book, fills };
}
