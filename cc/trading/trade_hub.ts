// Trade Hub district D10 (Financial Core). Pure. Defines the district and its market rules. Real-world trading is not connected.
export const TRADE_HUB = { id: "D10", name: "Financial Core / Trade Hub", academy: "Mercator Academy", sandboxEur: 50000 } as const;
export const MARKET_RULES = {
  mode: "PAPER_ONLY",
  realMoney: false,
  brokerConnected: false,
  exchangeConnected: false,
  instruments: ["STOCK", "CRYPTO"] as const,
} as const;
export function assertPaperOnly(): void {
  if (MARKET_RULES.realMoney || MARKET_RULES.brokerConnected || MARKET_RULES.exchangeConnected) throw new Error("trade hub must stay paper-only");
}
