// @vitest-environment jsdom
import React, { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InjectableDataListDesktopTabs } from "@orderly.network/trading/src/components/desktop/dataList/dataList.injectable";
import { InjectableDataListMobileTabs } from "@orderly.network/trading/src/components/mobile/dataList/dataList.injectable";
import {
  OrderlyThemeProvider,
  TabPanel,
  TabPanelGroup,
  Tabs,
} from "@orderly.network/ui";

// Exercise the same UI source in the test and in both trading plugins.
vi.mock("@orderly.network/ui", () => import("@orderly.network/ui/src/index"));

afterEach(cleanup);

function tabLabels() {
  return screen.getAllByRole("tab").map((tab) => tab.textContent);
}

describe("Tabs order", () => {
  it("does not refresh a stable panel when only its sibling changes", () => {
    const onRender = vi.fn();
    const stablePanel = (
      <React.Profiler id="filled" onRender={onRender}>
        <TabPanel value="filled" title="Filled" />
      </React.Profiler>
    );
    const view = (count: number) => (
      <OrderlyThemeProvider>
        <Tabs defaultValue="positions">
          <TabPanel value="positions" title={`Positions (${count})`} />
          {stablePanel}
        </Tabs>
      </OrderlyThemeProvider>
    );
    const { rerender } = render(view(0));
    onRender.mockClear();
    rerender(view(1));
    expect(tabLabels()).toEqual(["Positions (1)", "Filled"]);
    expect(onRender).not.toHaveBeenCalled();
  });

  it("reorders nested groups without remounting stateful panel wrappers", () => {
    const mounted = vi.fn();
    const unmounted = vi.fn();
    const onValueChange = vi.fn();
    let setIds: React.Dispatch<React.SetStateAction<string[]>>;

    function StatefulPanel({ id }: { id: string }) {
      React.useEffect(() => {
        mounted(id);
        return () => unmounted(id);
      }, [id]);
      return (
        <TabPanel value={id} title={id}>
          <input aria-label={id} defaultValue={id} />
        </TabPanel>
      );
    }
    function WrappedTabs() {
      const [ids, updateIds] = React.useState(["A", "C"]);
      setIds = updateIds;
      return (
        <TabPanelGroup>
          <>
            {ids.map((id) => (
              <StatefulPanel key={id} id={id} />
            ))}
          </>
          <TabPanelGroup>
            <TabPanel value="nested" title="Nested" />
          </TabPanelGroup>
        </TabPanelGroup>
      );
    }

    render(
      <OrderlyThemeProvider>
        <Tabs defaultValue="C" onValueChange={onValueChange}>
          <TabPanel value="first" title="First" />
          <WrappedTabs />
          <TabPanel value="last" title="Last" />
        </Tabs>
      </OrderlyThemeProvider>,
    );
    const selected = screen.getByRole("tab", { selected: true });
    const input = screen.getByRole("textbox", {
      name: "C",
    }) as HTMLInputElement;
    input.value = "Edited content";
    act(() => input.focus());
    expect(tabLabels()).toEqual(["First", "A", "C", "Nested", "Last"]);

    for (const ids of [
      ["A", "B", "C"],
      ["C", "A", "B"],
      ["B", "A", "C"],
      ["A", "C"],
    ]) {
      act(() => setIds(ids));
      expect(tabLabels()).toEqual(["First", ...ids, "Nested", "Last"]);
      expect(screen.getByRole("tab", { selected: true })).toBe(selected);
      expect(screen.getByRole("textbox", { name: "C" })).toBe(input);
      expect(input.value).toBe("Edited content");
      expect(document.activeElement).toBe(input);
    }
    expect(mounted.mock.calls.map(([id]) => id)).toEqual(["A", "C", "B"]);
    expect(unmounted.mock.calls.map(([id]) => id)).toEqual(["B"]);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it.each([
    ["desktop", InjectableDataListDesktopTabs],
    ["mobile", InjectableDataListMobileTabs],
  ])(
    "updates %s plugin tab order without changing selection or focus",
    (_, PluginTabs) => {
      const onValueChange = vi.fn();
      const mounted = vi.fn();
      const unmounted = vi.fn();
      function Content() {
        React.useEffect(() => {
          mounted();
          return unmounted;
        }, []);
        return <div>Selected plugin content</div>;
      }
      const content = <Content />;
      const view = (ids: string[], title = "C") => (
        <OrderlyThemeProvider>
          <Tabs defaultValue="C" onValueChange={onValueChange}>
            <TabPanel value="positions" title="Positions" />
            <PluginTabs
              items={ids.map((id) => ({
                id,
                title: id === "C" ? title : id,
                content: id === "C" ? content : <div>{id}</div>,
              }))}
            />
          </Tabs>
        </OrderlyThemeProvider>
      );
      const { rerender } = render(view(["A", "C"]));
      const selected = screen.getByRole("tab", { selected: true });
      act(() => selected.focus());
      expect(tabLabels()).toEqual(["Positions", "A", "C"]);

      for (const ids of [
        ["A", "B", "C"],
        ["C", "A", "B"],
        ["B", "A", "C"],
        ["A", "C"],
      ]) {
        rerender(view(ids));
        expect(tabLabels()).toEqual(["Positions", ...ids]);
        expect(screen.getByRole("tab", { selected: true })).toBe(selected);
        expect(document.activeElement).toBe(selected);
        expect(screen.getByRole("tabpanel").textContent).toBe(
          "Selected plugin content",
        );
      }
      rerender(view(["A", "C"], "Updated C"));
      expect(tabLabels()).toEqual(["Positions", "A", "Updated C"]);
      expect(screen.getByRole("tab", { selected: true })).toBe(selected);
      expect(document.activeElement).toBe(selected);
      expect(mounted).toHaveBeenCalledTimes(1);
      expect(unmounted).not.toHaveBeenCalled();
      expect(onValueChange).not.toHaveBeenCalled();
    },
  );

  it("keeps the current tab and order when a subset of panels refreshes", () => {
    const onValueChange = vi.fn();
    const view = (
      positions: React.ReactNode,
      pending: React.ReactNode,
      filled: React.ReactNode,
      count = 0,
    ) => (
      <StrictMode>
        <OrderlyThemeProvider>
          <Tabs defaultValue="positions" onValueChange={onValueChange}>
            <TabPanel
              value="positions"
              title={count ? `Positions (${count})` : "Positions"}
            >
              {positions}
            </TabPanel>
            <TabPanel value="pending" title="Pending">
              {pending}
            </TabPanel>
            <TabPanel value="tpsl" title="TP/SL">
              <div>TP/SL content</div>
            </TabPanel>
            <TabPanel value="filled" title="Filled">
              {filled}
            </TabPanel>
          </Tabs>
        </OrderlyThemeProvider>
      </StrictMode>
    );
    const pending = <div>Pending content</div>;
    const filled = <div>Filled content</div>;
    const initialOrder = ["Positions", "Pending", "TP/SL", "Filled"];
    const { rerender } = render(
      view(<div>Initial positions</div>, pending, filled),
    );
    expect(tabLabels()).toEqual(initialOrder);

    rerender(view(<div>Locally refreshed positions</div>, pending, filled));
    expect(tabLabels()).toEqual(initialOrder);
    expect(screen.getByRole("tabpanel").textContent).toBe(
      "Locally refreshed positions",
    );

    const refreshedPending = <div>Refreshed pending</div>;
    const refreshedFilled = <div>Refreshed filled</div>;
    rerender(
      view(
        <div>Parent refreshed positions</div>,
        refreshedPending,
        refreshedFilled,
      ),
    );
    expect(tabLabels()).toEqual(initialOrder);

    rerender(
      view(<div>Updated positions</div>, refreshedPending, refreshedFilled, 1),
    );
    expect(tabLabels()).toEqual(["Positions (1)", ...initialOrder.slice(1)]);
    const selected = screen.getByRole("tab", { selected: true });
    const panel = screen.getByRole("tabpanel");
    expect(selected.textContent).toBe("Positions (1)");
    expect(selected.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.textContent).toBe("Updated positions");
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("follows array and fragment order and keeps wrapped tabs appended", () => {
    const AppendedTabs = ({ firstTitle }: { firstTitle: string }) => (
      <>
        <TabPanel value="plugin-one" title={firstTitle} />
        <TabPanel value="plugin-two" title="Plugin two" />
      </>
    );
    const view = (order: string[], firstTitle = "Plugin one") => (
      <OrderlyThemeProvider>
        <Tabs defaultValue="Positions">
          <>
            {order.map((value) => (
              <TabPanel key={value} value={value} title={value} />
            ))}
          </>
          <AppendedTabs firstTitle={firstTitle} />
        </Tabs>
      </OrderlyThemeProvider>
    );
    const { rerender } = render(view(["Positions", "Pending", "Filled"]));
    expect(tabLabels()).toEqual([
      "Positions",
      "Pending",
      "Filled",
      "Plugin one",
      "Plugin two",
    ]);

    rerender(view(["Positions", "Filled"], "Updated plugin one"));
    expect(tabLabels()).toEqual([
      "Positions",
      "Filled",
      "Updated plugin one",
      "Plugin two",
    ]);

    rerender(view(["Positions", "Pending", "Filled"], "Updated plugin one"));
    expect(tabLabels()).toEqual([
      "Positions",
      "Pending",
      "Filled",
      "Updated plugin one",
      "Plugin two",
    ]);

    rerender(view(["Filled", "Positions", "Pending"], "Updated plugin one"));
    expect(tabLabels()).toEqual([
      "Filled",
      "Positions",
      "Pending",
      "Updated plugin one",
      "Plugin two",
    ]);
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe(
      "Positions",
    );
  });
});
