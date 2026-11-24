// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useHoldingsPositionRows } from "@orderly.network/prediction/src/prediction/dataPanels/holdings/holdingsTable.script";
import type { PredictionAccountPanelState } from "@orderly.network/prediction/src/prediction/prediction.types";

const stream = vi.hoisted(() => ({
  prices: {} as Record<string, number>,
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    stream.listeners.add(listener);
    return () => stream.listeners.delete(listener);
  },
}));

vi.mock("@orderly.network/hooks", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useMarkPricesStream: () => ({
      data: useSyncExternalStore(stream.subscribe, () => stream.prices),
    }),
  };
});

const publishMarks = (prices: Record<string, number>) => {
  act(() => {
    stream.prices = prices;
    stream.listeners.forEach((listener) => listener());
  });
};

afterEach(() => {
  cleanup();
  stream.prices = {};
});

it("revalues current and managed positions from each round's mark without a position refresh", () => {
  const firstRound = "PERP_BTC5M2601011200_USDC";
  const otherRound = "PERP_BTC10M2601011200_USDC";
  const state: PredictionAccountPanelState = {
    accountReady: true,
    roundNow: Date.UTC(2026, 0, 1, 12, 1),
    balance: 0,
    positions: [
      {
        accountId: "main",
        symbol: firstRound,
        outcome: "up",
        quantity: 12,
        averagePrice: 0.32,
        markPrice: 0.77,
      },
      {
        accountId: "child",
        symbol: otherRound,
        outcome: "down",
        quantity: 10,
        averagePrice: 0.4,
        markPrice: 0.3,
      },
    ],
    openOrders: [],
    pendingOrdersComplete: true,
    history: [],
    settlements: [],
    historyRecords: [],
    historyLoading: false,
    pendingSettlementSymbols: [],
    hasFeeConfig: true,
    isSubmitting: false,
    feeRates: { takerRate: 0, makerRate: 0, takerBps: 0, makerBps: 0 },
    isRegionRestricted: false,
    ordersLoading: false,
    positionsLoading: false,
    availableQuantity: () => 0,
    isOrderTradable: () => false,
    cancelOrder: async () => undefined,
    cancelAllOrders: async () => true,
    editPendingOrder: async () => true,
    estimateFee: () => undefined,
  };
  const matches = () => true;
  const { result } = renderHook(() => useHoldingsPositionRows(state, matches));
  const values = () =>
    result.current.map(({ lastPrice, uPnL }) => [lastPrice, uPnL]);

  expect(values()).toEqual([
    [0.77, 5.4],
    [0.3, -1],
  ]);

  publishMarks({ [firstRound]: 0.52, [otherRound]: 0.45 });
  expect(values()).toEqual([
    [0.52, 2.4],
    [0.55, 1.5],
  ]);

  publishMarks({ [firstRound]: 0, [otherRound]: 0 });
  expect(values()).toEqual([
    [0, -3.84],
    [1, 6],
  ]);

  publishMarks({ [otherRound]: NaN });
  expect(values()).toEqual([
    [0.77, 5.4],
    [0.3, -1],
  ]);
});
