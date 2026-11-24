// @vitest-environment jsdom
import { StrictMode, type PropsWithChildren } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAnnouncement } from "../hooks/useAnnouncement";
import { useMaintenanceAnnouncement } from "../hooks/useMaintenanceAnnouncement";
import {
  AnnouncementArticlesContext,
  useAnnouncementArticles,
} from "./context";
import { localizeAnnouncement, localizeArticle } from "./model";
import { AnnouncementProvider } from "./provider";
import type { AnnouncementArticle, AnnouncementListRow } from "./types";
import { useAnnouncementDetail } from "./useAnnouncementDetail";
import { useAnnouncementList } from "./useAnnouncementList";

const fixture = vi.hoisted(() => ({
  brokerId: "a" as string | undefined,
  widgetConfigs: undefined as
    | undefined
    | { announcement?: { excludeOfficial?: boolean } },
  apiBaseUrl: "https://api.example",
  locale: "en",
  markets: [{ symbol: "PERP_BTC_USDC" }],
  maintenance: {} as {
    startTime?: number;
    endTime?: number;
    status?: number;
    brokerName?: string;
  },
  context: {} as {
    dataAdapter?: { announcementList: (data: unknown[]) => unknown[] };
  },
  list: vi.fn(),
  active: vi.fn(),
  version: 10,
  detail: vi.fn(),
  handlers: new Map<string, (message: unknown) => void>(),
  connection: undefined as undefined | ((event: unknown) => void),
  ws: { subscribe: vi.fn(), on: vi.fn(), off: vi.fn() },
}));
vi.mock("@orderly.network/hooks", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@orderly.network/hooks")>();
  return {
    ...actual,
    useConfig: (key: string) =>
      key === "brokerId"
        ? fixture.brokerId
        : key === "apiBaseUrl"
          ? fixture.apiBaseUrl
          : "Broker A",
    useLazyQuery: (url: string) => ({
      trigger: async (params?: unknown) => {
        if (url?.includes("/detail")) return fixture.detail(url, params);
        if (url?.includes("/active")) return fixture.active(url, params);
        return fixture.list(url, params);
      },
    }),
    useMarketList: () => fixture.markets,
    useOrderlyContext: () => fixture.context,
    useWS: () => fixture.ws,
    useMaintenanceStatus: () => fixture.maintenance,
  };
});
vi.mock("@orderly.network/i18n", () => ({
  useTranslation: () => ({
    i18n: { language: fixture.locale },
    t: (key: string) => key,
  }),
}));
vi.mock("@orderly.network/ui", () => ({}));
vi.mock("@orderly.network/react-app", () => ({
  useAppContext: () => ({
    widgetConfigs: fixture.widgetConfigs,
    setShowAnnouncement: () => {},
  }),
}));

const row = (id = 1, updated_time = 10): AnnouncementListRow => ({
  announcement_id: id,
  updated_time,
  published_time: 1,
  category: "CAMPAIGN",
  is_official: false,
  notification_card_end_time: Date.now() + 60000,
  translations: {
    en: { title: "English title" },
    ja: { title: "日本語タイトル" },
  },
});
const full = (id = 1, updated_time = 10): AnnouncementArticle => ({
  ...row(id, updated_time),
  is_official: false,
  translations: {
    en: { title: "English title", content: "English body" },
    ja: { title: "日本語タイトル", content: "日本語本文" },
  },
});
const response = (rows = [row()]) => ({
  rows,
  meta: { total: rows.length, records_per_page: 20, current_page: 1 },
  last_updated_time: Math.max(0, ...rows.map((item) => item.updated_time)),
});
const activeResponse = (rows: AnnouncementArticle[] = [full()]) => ({
  rows,
  last_updated_time: Math.max(0, ...rows.map((item) => item.updated_time)),
});
const unreadKey = (broker: string | null = "a") =>
  `orderly_announcement_unread:${JSON.stringify(broker)}`;
const wrapper = ({ children }: PropsWithChildren) => (
  <AnnouncementProvider>{children}</AnnouncementProvider>
);
async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}
async function push(
  id: number,
  updated_time: number,
  topic = "a$announcement",
) {
  fixture.version = updated_time;
  await act(async () => {
    fixture.handlers.get(topic)?.({ announcement_id: id, updated_time });
  });
}
beforeEach(() => {
  localStorage.clear();
  fixture.brokerId = "a";
  fixture.widgetConfigs = undefined;
  fixture.apiBaseUrl = "https://api.example";
  fixture.locale = "en";
  fixture.markets = [{ symbol: "PERP_BTC_USDC" }];
  fixture.context = {};
  fixture.maintenance = {};
  fixture.version = 10;
  fixture.list.mockReset().mockResolvedValue(response());
  fixture.active
    .mockReset()
    .mockImplementation(async () => activeResponse([full(1, fixture.version)]));
  fixture.detail
    .mockReset()
    .mockImplementation(async (_url, params) =>
      full(Number(params.announcement_id), fixture.version),
    );
  fixture.handlers.clear();
  fixture.connection = undefined;
  fixture.ws.subscribe
    .mockReset()
    .mockImplementation((topic, { onMessage }) => {
      fixture.handlers.set(topic, onMessage);
      return () => fixture.handlers.delete(topic);
    });
  fixture.ws.on.mockReset().mockImplementation((_event, callback) => {
    fixture.connection = callback;
  });
  fixture.ws.off.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("default announcement sources", () => {
  it.each([
    undefined,
    {},
    { announcement: {} },
    { announcement: { excludeOfficial: false } },
  ])(
    "includes official announcements by default with configuration %j",
    async (config) => {
      fixture.widgetConfigs = config;
      const official = { ...full(2), is_official: true, slug: "official-post" };
      fixture.list.mockResolvedValue(response([row(), official]));
      fixture.active.mockResolvedValue(activeResponse([full(), official]));
      fixture.detail.mockResolvedValue(official);
      const { result } = renderHook(
        () => ({
          source: useAnnouncementArticles(),
          page: useAnnouncementList({ page: 2 }),
          detail: useAnnouncementDetail({ id: "2" }),
          slug: useAnnouncementDetail({ slug: "official-post" }, true),
        }),
        { wrapper },
      );
      await settle();
      expect(
        result.current.source.articles.map((item) => item.announcement_id),
      ).toEqual([2, 1]);
      expect(
        result.current.page.articles.map((item) => item.announcement_id),
      ).toEqual([2, 1]);
      expect(
        result.current.source.scaffoldState?.cardTips?.map(
          (item) => item.announcement_id,
        ),
      ).toEqual([2, 1]);
      expect(result.current.detail.article?.announcement_id).toBe(2);
      expect(result.current.slug.article?.announcement_id).toBe(2);
      for (const [, params] of fixture.list.mock.calls)
        expect(params.exclude_official).toBe("false");
      expect(fixture.active.mock.calls[0][1]).toMatchObject({
        broker_id: "a",
        exclude_official: "false",
      });
      expect([...fixture.handlers.keys()]).toEqual([
        "orderly_official$announcement",
        "a$announcement",
      ]);
    },
  );
  it("reads and subscribes to official announcements without a broker by default", async () => {
    fixture.brokerId = undefined;
    const official = { ...full(2), is_official: true };
    fixture.list.mockResolvedValue(response([official]));
    fixture.active.mockResolvedValue(activeResponse([official]));
    const { result } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    expect(result.current.articles.map((item) => item.announcement_id)).toEqual(
      [2],
    );
    expect(fixture.list.mock.calls[0][1]).toEqual({
      exclude_official: "false",
      page: "1",
      size: "5",
    });
    expect(fixture.active.mock.calls[0][1]).toEqual({
      exclude_official: "false",
      locale: "en",
    });
    expect([...fixture.handlers.keys()]).toEqual([
      "orderly_official$announcement",
    ]);
  });

  it.each([{ announcement: { excludeOfficial: true } }])(
    "excludes official announcements with configuration %j",
    async (config) => {
      fixture.widgetConfigs = config;
      fixture.list.mockResolvedValue(
        response([row(), { ...row(2), is_official: true }]),
      );
      fixture.active.mockResolvedValue(
        activeResponse([full(), { ...full(2), is_official: true }]),
      );
      fixture.detail.mockResolvedValue({ ...full(2), is_official: true });
      const { result } = renderHook(
        () => ({
          source: useAnnouncementArticles(),
          page: useAnnouncementList({ page: 2 }),
          detail: useAnnouncementDetail({ id: "2" }),
          officialSlug: useAnnouncementDetail({ slug: "official-post" }, true),
        }),
        { wrapper },
      );
      await settle();
      expect(
        result.current.source.articles.map((item) => item.announcement_id),
      ).toEqual([1]);
      expect(
        result.current.page.articles.map((item) => item.announcement_id),
      ).toEqual([1]);
      expect(
        result.current.source.scaffoldState?.cardTips?.map(
          (item) => item.announcement_id,
        ),
      ).toEqual([1]);
      expect(result.current.detail).toMatchObject({
        status: "ready",
        article: undefined,
      });
      expect(result.current.officialSlug).toMatchObject({
        status: "ready",
        article: undefined,
      });
      expect(fixture.detail).toHaveBeenCalledTimes(1);
      for (const [, params] of fixture.list.mock.calls)
        expect(params.exclude_official).toBe("true");
      expect(fixture.active.mock.calls[0][1]).toMatchObject({
        broker_id: "a",
        exclude_official: "true",
        locale: "en",
      });
      expect([...fixture.handlers.keys()]).toEqual(["a$announcement"]);
    },
  );

  it("clears official data and unsubscribes when exclusion is explicitly enabled", async () => {
    fixture.list.mockResolvedValue(response([{ ...row(), is_official: true }]));
    fixture.active.mockResolvedValue(
      activeResponse([{ ...full(), is_official: true }]),
    );
    const { result, rerender } = renderHook(useAnnouncementArticles, {
      wrapper,
    });
    await settle();
    expect(result.current.articles).toHaveLength(1);
    expect(fixture.handlers.has("orderly_official$announcement")).toBe(true);
    fixture.widgetConfigs = { announcement: { excludeOfficial: true } };
    rerender();
    expect(result.current.articles).toEqual([]);
    await settle();
    expect(result.current.scaffoldState?.cardTips).toEqual([]);
    expect([...fixture.handlers.keys()]).toEqual(["a$announcement"]);
    expect(fixture.list.mock.calls.at(-1)?.[1].exclude_official).toBe("true");
  });

  it.each([0, 2])(
    "retains maintenance cards and dialogs without a broker at status %s",
    async (status) => {
      fixture.widgetConfigs = { announcement: { excludeOfficial: true } };
      fixture.brokerId = undefined;
      fixture.maintenance = {
        startTime: 10,
        endTime: 20,
        status,
        brokerName: "Broker",
      };
      const { result } = renderHook(
        () => ({
          cards: useAnnouncement(),
          page: useAnnouncementList(),
          detail: useAnnouncementDetail({ id: "2" }),
        }),
        { wrapper },
      );
      await settle();
      expect(result.current.page).toMatchObject({
        total: 0,
        articles: [],
        status: "ready",
      });
      expect(result.current.detail).toMatchObject({
        article: undefined,
        status: "ready",
      });
      expect(
        result.current.cards.cardTips?.map((item) => item.announcement_id),
      ).toEqual(["-1"]);
      expect(result.current.cards.showAnnouncement).toBe(true);
      expect(result.current.cards.maintenanceDialogInfo).toBe(
        status === 2 ? "maintenance.dialog.description" : undefined,
      );
      expect(fixture.list).not.toHaveBeenCalled();
      expect(fixture.active).not.toHaveBeenCalled();
      expect(fixture.detail).not.toHaveBeenCalled();
      expect(fixture.ws.subscribe).not.toHaveBeenCalled();
      act(() => result.current.cards.openMessageCenter?.());
      expect(result.current.cards.showAnnouncement).toBe(false);
      expect(result.current.cards.cardTips).toHaveLength(1);
      expect(result.current.cards.maintenanceDialogInfo).toBe(
        status === 2 ? "maintenance.dialog.description" : undefined,
      );
    },
  );
});

describe("direct slug details", () => {
  const slugArticle = (
    id = 55,
    is_official = false,
    slug = "release-notes",
    updated_time = 10,
  ) => ({
    ...full(id, updated_time),
    slug,
    is_official,
  });
  function server(initial = [slugArticle(), slugArticle(90, true)]) {
    const state = { rows: initial };
    fixture.list.mockResolvedValue(response([]));
    fixture.active.mockResolvedValue(activeResponse([]));
    fixture.detail.mockImplementation(async (_url, params) => {
      const found = state.rows.find((row) =>
        params.announcement_id !== undefined
          ? String(row.announcement_id) === params.announcement_id
          : row.slug === params.slug &&
            row.is_official === (params.is_official === true) &&
            (row.is_official ||
              (!!params.broker_id &&
                (!row.broker_id || row.broker_id === params.broker_id))),
      );
      if (!found) throw { status: 404 };
      return found;
    });
    return state;
  }
  it.each([false, true])(
    "queries an explicit numeric slug with source %s",
    async (isOfficial) => {
      server([slugArticle(55, false, "123"), slugArticle(90, true, "123")]);
      const { result } = renderHook(
        () => useAnnouncementDetail({ slug: "123" }, isOfficial),
        { wrapper },
      );
      await settle();
      expect(result.current.article).toMatchObject({
        announcement_id: isOfficial ? 90 : 55,
        slug: "123",
        is_official: isOfficial,
      });
      expect(fixture.detail).toHaveBeenCalledExactlyOnceWith(
        "https://api.example/v2/public/announcement/detail",
        {
          slug: "123",
          ...(isOfficial ? { is_official: true } : { broker_id: "a" }),
        },
      );
    },
  );
  it("keeps explicit ID lookup independent of the source", async () => {
    server();
    const { result } = renderHook(() => useAnnouncementDetail({ id: "90" }), {
      wrapper,
    });
    await settle();
    expect(result.current.article).toMatchObject({
      announcement_id: 90,
      is_official: true,
    });
    expect(fixture.detail).toHaveBeenCalledExactlyOnceWith(
      "https://api.example/v2/public/announcement/detail",
      { announcement_id: "90", broker_id: "a" },
    );
  });
  it.each([undefined, false, true])(
    "requests an old slug directly with source %s without fetching a complete list",
    async (isOfficial) => {
      server();
      fixture.list.mockRejectedValue(new Error("lists unavailable"));
      const { result } = renderHook(
        () => ({
          detail: useAnnouncementDetail("release-notes", isOfficial),
          page: useAnnouncementList({ category: "legal", page: 3 }),
        }),
        { wrapper },
      );
      await settle();
      expect(result.current.detail).toMatchObject({
        status: "ready",
        article: {
          announcement_id: isOfficial ? 90 : 55,
          is_official: isOfficial ?? false,
        },
      });
      expect(fixture.detail).toHaveBeenCalledExactlyOnceWith(
        "https://api.example/v2/public/announcement/detail",
        {
          slug: "release-notes",
          ...(isOfficial ? { is_official: true } : { broker_id: "a" }),
        },
      );
      expect(
        fixture.list.mock.calls.every(
          ([, params]) => params.page && params.size,
        ),
      ).toBe(true);
      expect(result.current.page.status).toBe("error");
    },
  );
  it.each(["missing", "official-only"])(
    "does not fall back to a list or official source for %s",
    async (scenario) => {
      server(scenario === "missing" ? [] : [slugArticle(90, true)]);
      const { result } = renderHook(
        () => useAnnouncementDetail("release-notes"),
        { wrapper },
      );
      await settle();
      expect(result.current).toMatchObject({
        status: "ready",
        article: undefined,
      });
      expect(fixture.detail).toHaveBeenCalledTimes(1);
      expect(
        fixture.list.mock.calls.every(([, params]) => params.size === "5"),
      ).toBe(true);
    },
  );
  it("switches same-slug sources without sharing their bodies", async () => {
    server();
    const { result, rerender } = renderHook(
      ({ official }) => useAnnouncementDetail("release-notes", official),
      { wrapper, initialProps: { official: true } },
    );
    await settle();
    expect(result.current.article?.announcement_id).toBe(90);
    rerender({ official: false });
    await settle();
    expect(result.current.article?.announcement_id).toBe(55);
    rerender({ official: true });
    await settle();
    expect(result.current.article?.announcement_id).toBe(90);
  });
  it("scopes identical platform slugs to the configured broker without sending is_official", async () => {
    server([
      { ...slugArticle(55), broker_id: "a" },
      { ...slugArticle(66), broker_id: "b" },
      { ...slugArticle(90, true), broker_id: "" },
    ]);
    const { result, rerender } = renderHook(
      () => useAnnouncementDetail("release-notes"),
      { wrapper },
    );
    await settle();
    expect(result.current.article?.announcement_id).toBe(55);
    expect(fixture.detail).toHaveBeenLastCalledWith(expect.any(String), {
      slug: "release-notes",
      broker_id: "a",
    });
    fixture.brokerId = "b";
    rerender();
    await settle();
    expect(result.current.article?.announcement_id).toBe(66);
    expect(fixture.detail).toHaveBeenLastCalledWith(expect.any(String), {
      slug: "release-notes",
      broker_id: "b",
    });
    expect(
      fixture.detail.mock.calls.every(
        ([, params]) =>
          !("is_official" in params) && !("announcement_id" in params),
      ),
    ).toBe(true);
  });
  it("does not query platform without a broker but can open official slugs", async () => {
    server();
    fixture.brokerId = undefined;
    const { result, rerender } = renderHook(
      ({ official }) => useAnnouncementDetail("release-notes", official),
      { wrapper, initialProps: { official: false } },
    );
    await settle();
    expect(result.current).toMatchObject({
      status: "ready",
      article: undefined,
    });
    expect(fixture.detail).not.toHaveBeenCalled();
    rerender({ official: true });
    await settle();
    expect(result.current.article?.announcement_id).toBe(90);
    expect(fixture.detail).toHaveBeenLastCalledWith(expect.any(String), {
      slug: "release-notes",
      is_official: true,
    });
  });
  it("blocks excluded official slugs without blocking platform details behind a list adapter", async () => {
    server();
    fixture.widgetConfigs = { announcement: { excludeOfficial: true } };
    fixture.context = { dataAdapter: { announcementList: () => [] } };
    const { result, rerender } = renderHook(
      ({ official }) => useAnnouncementDetail("release-notes", official),
      { wrapper, initialProps: { official: true } },
    );
    await settle();
    expect(result.current.article).toBeUndefined();
    expect(fixture.detail).not.toHaveBeenCalled();
    rerender({ official: false });
    await settle();
    expect(result.current.article?.announcement_id).toBe(55);
  });
  it("applies market visibility to direct detail bodies", async () => {
    const hidden = slugArticle();
    hidden.category = "LISTINGS";
    hidden.translations.en.title = "New listing: $SOL";
    server([hidden]);
    const { result } = renderHook(
      () => useAnnouncementDetail("release-notes"),
      { wrapper },
    );
    await settle();
    expect(result.current).toMatchObject({
      status: "ready",
      article: undefined,
    });
    expect(fixture.detail).toHaveBeenCalledTimes(1);
  });
  it("preserves live bell and card slug links without per-card detail reads", async () => {
    fixture.list.mockResolvedValue(response([slugArticle()]));
    fixture.active.mockResolvedValue(activeResponse([slugArticle()]));
    const { result } = renderHook(() => useAnnouncement(), { wrapper });
    await settle();
    const expected = {
      slug: "release-notes",
      url: "/announcement/release-notes?is_official=false",
    };
    expect(result.current.tips[0]).toMatchObject(expected);
    expect(result.current.cardTips?.[0]).toMatchObject(expected);
    expect(fixture.detail).not.toHaveBeenCalled();
  });
  it("shows loading and retries only the failed slug detail", async () => {
    server();
    let finish!: (value: AnnouncementArticle) => void;
    fixture.detail.mockImplementationOnce(
      async () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { result } = renderHook(
      () => useAnnouncementDetail("release-notes"),
      { wrapper },
    );
    await settle();
    expect(result.current.status).toBe("loading");
    await act(async () => finish(slugArticle()));
    expect(result.current.article?.announcement_id).toBe(55);
    fixture.detail.mockRejectedValueOnce({ status: 503 });
    await act(async () => result.current.retry());
    expect(result.current.status).toBe("error");
    const listReads = fixture.list.mock.calls.length;
    const activeReads = fixture.active.mock.calls.length;
    await act(async () => result.current.retry());
    expect(result.current).toMatchObject({
      status: "ready",
      article: { announcement_id: 55 },
    });
    expect(fixture.list).toHaveBeenCalledTimes(listReads);
    expect(fixture.active).toHaveBeenCalledTimes(activeReads);
  });
  it("revalidates slug bodies on recovery without fetching a full list", async () => {
    vi.useFakeTimers();
    const state = server();
    const { result } = renderHook(
      () => useAnnouncementDetail("release-notes"),
      { wrapper },
    );
    await settle();
    state.rows[0] = slugArticle(55, false, "release-notes", 20);
    state.rows[0].translations.en.content = "Recovered body";
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(result.current.article?.content).toBe("Recovered body");
    expect(fixture.list.mock.calls.every(([, params]) => params.page)).toBe(
      true,
    );
  });
  it("verifies pushes by ID and removes all aliases when unpublished", async () => {
    const state = server();
    const { result } = renderHook(
      () => ({
        slug: useAnnouncementDetail("release-notes"),
        id: useAnnouncementDetail("55"),
      }),
      { wrapper },
    );
    await settle();
    state.rows[0] = slugArticle(55, false, "release-notes", 20);
    state.rows[0].translations.en.content = "Updated body";
    fixture.detail.mockClear();
    await push(55, 20);
    expect(result.current.slug.article?.content).toBe("Updated body");
    expect(result.current.id.article?.content).toBe("Updated body");
    expect(
      fixture.detail.mock.calls.every(
        ([, params]) =>
          params.announcement_id === "55" &&
          !("is_official" in params) &&
          !("slug" in params),
      ),
    ).toBe(true);
    state.rows = state.rows.filter((row) => row.announcement_id !== 55);
    await push(55, 30);
    expect(result.current.slug).toMatchObject({
      status: "ready",
      article: undefined,
    });
    expect(result.current.id).toMatchObject({
      status: "ready",
      article: undefined,
    });
  });
  it.each(["slug", "source"])(
    "rejects a mismatched %s response before populating ID cache",
    async (field) => {
      server();
      fixture.detail.mockResolvedValue(
        field === "slug"
          ? slugArticle(55, false, "other")
          : slugArticle(55, true),
      );
      const { result } = renderHook(
        () => ({
          detail: useAnnouncementDetail("release-notes"),
          source: useAnnouncementArticles(),
        }),
        { wrapper },
      );
      await settle();
      expect(result.current.detail).toMatchObject({
        status: "error",
        article: undefined,
      });
      expect(result.current.source.getDetail?.("55").article).toBeUndefined();
    },
  );
  it("discards a slow slug response when broker scope changes", async () => {
    server();
    let finish!: (value: AnnouncementArticle) => void;
    fixture.detail.mockImplementation(async (_url, params) =>
      params.broker_id === "a"
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : slugArticle(66),
    );
    const { result, rerender } = renderHook(
      () => useAnnouncementDetail("release-notes"),
      { wrapper },
    );
    await settle();
    fixture.brokerId = "b";
    rerender();
    await settle();
    expect(result.current.article?.announcement_id).toBe(66);
    await act(async () => finish(slugArticle()));
    expect(result.current.article?.announcement_id).toBe(66);
  });
  it("deduplicates concurrent slug readers and isolates route changes", async () => {
    server();
    let finish!: (value: AnnouncementArticle) => void;
    fixture.detail.mockImplementation(async (_url, params) =>
      params.slug === "release-notes"
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : slugArticle(66, false, "new-post"),
    );
    const { result, rerender } = renderHook(
      ({ slug }) => ({
        current: useAnnouncementDetail(slug),
        other: useAnnouncementDetail(slug),
      }),
      { wrapper, initialProps: { slug: "release-notes" } },
    );
    await settle();
    expect(fixture.detail).toHaveBeenCalledTimes(1);
    rerender({ slug: "new-post" });
    await settle();
    expect(result.current.current.article?.announcement_id).toBe(66);
    await act(async () => finish(slugArticle()));
    expect(result.current.current.article?.announcement_id).toBe(66);
  });
  it.each(["a", undefined])(
    "preserves official legacy IDs with broker %s without sending slug or default source",
    async (brokerId) => {
      server();
      fixture.brokerId = brokerId;
      const { result } = renderHook(() => useAnnouncementDetail("90"), {
        wrapper,
      });
      await settle();
      expect(result.current.article?.announcement_id).toBe(90);
      expect(fixture.detail).toHaveBeenCalledExactlyOnceWith(
        expect.any(String),
        {
          announcement_id: "90",
          ...(brokerId ? { broker_id: brokerId } : {}),
        },
      );
    },
  );
  it("resolves complete custom context articles without production requests", () => {
    const articles = [slugArticle(), slugArticle(90, true)].map((article) =>
      localizeArticle(article, "en"),
    );
    const loadDetail = vi.fn();
    const custom = ({ children }: PropsWithChildren) => (
      <AnnouncementArticlesContext.Provider
        value={{
          articles,
          status: "ready",
          refresh: vi.fn(),
          retry: vi.fn(),
          loadDetail,
        }}
      >
        <AnnouncementProvider>{children}</AnnouncementProvider>
      </AnnouncementArticlesContext.Provider>
    );
    const { result } = renderHook(
      () => useAnnouncementDetail("release-notes"),
      { wrapper: custom },
    );
    expect(result.current.article?.announcement_id).toBe(55);
    expect(loadDetail).not.toHaveBeenCalled();
    expect(fixture.list).not.toHaveBeenCalled();
    expect(fixture.detail).not.toHaveBeenCalled();
  });
  it("loads an incomplete custom article through its existing ID method", () => {
    const article = {
      ...localizeAnnouncement({ ...row(55), slug: "release-notes" }, "en"),
      content: undefined,
    };
    const loadDetail = vi.fn();
    const custom = ({ children }: PropsWithChildren) => (
      <AnnouncementArticlesContext.Provider
        value={{
          articles: [article],
          status: "ready",
          refresh: vi.fn(),
          retry: vi.fn(),
          loadDetail,
        }}
      >
        <AnnouncementProvider>{children}</AnnouncementProvider>
      </AnnouncementArticlesContext.Provider>
    );
    const { result } = renderHook(
      () => useAnnouncementDetail("release-notes"),
      { wrapper: custom },
    );
    expect(loadDetail).toHaveBeenCalledWith("55", true);
    expect(result.current.article).toBeUndefined();
    expect(fixture.detail).not.toHaveBeenCalled();
  });
  it("remains usable under StrictMode cleanup and restart", async () => {
    server();
    const strict = ({ children }: PropsWithChildren) => (
      <StrictMode>
        <AnnouncementProvider>{children}</AnnouncementProvider>
      </StrictMode>
    );
    const { result } = renderHook(
      () => useAnnouncementDetail("release-notes"),
      { wrapper: strict },
    );
    await settle();
    expect(result.current.article?.announcement_id).toBe(55);
  });
});

describe("production announcement provider", () => {
  it("reads a direct detail even when the already loaded list has not seen its publication", async () => {
    fixture.list.mockResolvedValue(response([]));
    const { result, rerender } = renderHook(
      ({ id }: { id?: string }) => ({
        source: useAnnouncementArticles(),
        detail: useAnnouncementDetail(id),
      }),
      { wrapper, initialProps: { id: undefined } },
    );
    await settle();
    expect(result.current.source.status).toBe("ready");
    rerender({ id: "1" });
    await settle();
    expect(result.current.detail.article?.content).toBe("English body");
    expect(fixture.detail).toHaveBeenCalledTimes(1);
  });
  it("does not let acknowledging one broker overwrite another broker's concurrent unread state", async () => {
    localStorage.setItem(unreadKey("a"), "true");
    const { result } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    // Simulate another tab writing B before A receives that tab's storage event.
    localStorage.setItem(unreadKey("b"), "true");
    act(() => result.current.scaffoldState?.openMessageCenter?.());
    expect(localStorage.getItem(unreadKey("a"))).toBe("false");
    expect(localStorage.getItem(unreadKey("b"))).toBe("true");
  });
  it("reminds for a push whose version was already fetched by foreground recovery", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    fixture.list.mockResolvedValue(response([row(1, 20)]));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(result.current.scaffoldState?.hasUnread).toBe(false);
    await push(1, 20);
    expect(result.current.scaffoldState).toMatchObject({
      hasUnread: true,
      showAnnouncement: true,
    });
  });
  it("shares one list and subscription set across nested automatic providers", async () => {
    const nested = ({ children }: PropsWithChildren) => (
      <AnnouncementProvider>
        <AnnouncementProvider>{children}</AnnouncementProvider>
      </AnnouncementProvider>
    );
    const { result } = renderHook(useAnnouncementArticles, { wrapper: nested });
    await settle();
    expect(result.current.articles[0].title).toBe("English title");
    expect(fixture.list).toHaveBeenCalledTimes(1);
    expect(fixture.list).toHaveBeenCalledWith(
      "https://api.example/v2/public/announcement",
      { broker_id: "a", exclude_official: "false", page: "1", size: "5" },
    );
    expect(fixture.ws.subscribe.mock.calls.map(([topic]) => topic)).toEqual([
      "orderly_official$announcement",
      "a$announcement",
    ]);
    expect(fixture.detail).not.toHaveBeenCalled();
    expect(result.current.scaffoldState).toMatchObject({
      hasUnread: false,
      showAnnouncement: true,
    });
  });
  it("localizes list titles without requiring content and falls back whole detail translations", () => {
    expect(localizeAnnouncement(row(), "ja").title).toBe("日本語タイトル");
    const article = full();
    article.translations.ja!.content = " ";
    expect(localizeArticle(article, "ja")).toMatchObject({
      title: "English title",
      content: "English body",
      contentLocale: "en",
    });
  });
  it("loads direct details with broker scope and shares the body with the selected card", async () => {
    const { result } = renderHook(
      () => ({
        value: useAnnouncementArticles(),
        detail: useAnnouncementDetail("1"),
      }),
      { wrapper },
    );
    await settle();
    expect(result.current.detail.article?.content).toBe("English body");
    expect(fixture.detail).toHaveBeenLastCalledWith(
      "https://api.example/v2/public/announcement/detail",
      { announcement_id: "1", broker_id: "a" },
    );
    fixture.detail.mockClear();
    await act(async () =>
      result.current.value.scaffoldState?.onCurrentChange?.(1),
    );
    expect(fixture.detail).not.toHaveBeenCalled();
    expect(result.current.value.scaffoldState?.cardTips?.[0].message).toBe(
      "English body",
    );
  });
  it("keeps publication unread when cards close and clears it when opening the bell", async () => {
    fixture.active.mockResolvedValueOnce(activeResponse([]));
    const { result } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    expect(result.current.scaffoldState?.showAnnouncement).toBe(false);
    fixture.list.mockResolvedValue(response([row(1, 20)]));
    await push(1, 20);
    expect(result.current.scaffoldState).toMatchObject({
      hasUnread: true,
      showAnnouncement: true,
    });
    act(() => result.current.scaffoldState?.closeTips());
    expect(result.current.scaffoldState).toMatchObject({
      hasUnread: true,
      showAnnouncement: false,
    });
    act(() => result.current.scaffoldState?.openMessageCenter?.());
    expect(result.current.scaffoldState).toMatchObject({
      hasUnread: false,
      showAnnouncement: false,
    });
    await push(1, 20);
    expect(result.current.scaffoldState).toMatchObject({
      hasUnread: false,
      showAnnouncement: false,
    });
  });
  it("saves per-broker unread and responds to another tab without reopening local cards", async () => {
    localStorage.setItem(unreadKey("a"), "true");
    localStorage.setItem(unreadKey("b"), "false");
    const { result, rerender } = renderHook(useAnnouncementArticles, {
      wrapper,
    });
    await settle();
    expect(result.current.scaffoldState?.hasUnread).toBe(true);
    act(() => result.current.scaffoldState?.closeTips());
    act(() => {
      localStorage.setItem(unreadKey("a"), "false");
      localStorage.setItem(unreadKey("b"), "true");
      window.dispatchEvent(
        new StorageEvent("storage", { key: unreadKey("a") }),
      );
    });
    expect(result.current.scaffoldState).toMatchObject({
      hasUnread: false,
      showAnnouncement: false,
    });
    fixture.brokerId = "b";
    rerender();
    expect(result.current.articles).toEqual([]);
    expect(result.current.scaffoldState?.hasUnread).toBe(true);
    await settle();
    expect(fixture.handlers.has("a$announcement")).toBe(false);
    expect(fixture.handlers.has("b$announcement")).toBe(true);
  });
  it("clears old content immediately on broker and environment changes", async () => {
    const { result, rerender } = renderHook(useAnnouncementArticles, {
      wrapper,
    });
    await settle();
    fixture.apiBaseUrl = "https://other.example";
    fixture.list.mockImplementation(() => new Promise(() => {}));
    rerender();
    expect(result.current.articles).toEqual([]);
    expect(result.current.status).toBe("loading");
    expect(fixture.list).toHaveBeenLastCalledWith(
      "https://other.example/v2/public/announcement",
      { broker_id: "a", exclude_official: "false", page: "1", size: "5" },
    );
  });
  it("applies widget configuration changes to requests and subscriptions", async () => {
    const { rerender } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    expect(fixture.handlers.has("orderly_official$announcement")).toBe(true);

    fixture.widgetConfigs = { announcement: { excludeOfficial: true } };
    rerender();
    await settle();
    expect(fixture.list).toHaveBeenLastCalledWith(
      "https://api.example/v2/public/announcement",
      { broker_id: "a", exclude_official: "true", page: "1", size: "5" },
    );
    expect(fixture.handlers.has("orderly_official$announcement")).toBe(false);
    expect(fixture.handlers.has("a$announcement")).toBe(true);

    fixture.widgetConfigs = { announcement: { excludeOfficial: false } };
    rerender();
    await settle();
    expect(fixture.list).toHaveBeenLastCalledWith(
      "https://api.example/v2/public/announcement",
      { broker_id: "a", exclude_official: "false", page: "1", size: "5" },
    );
    expect(fixture.handlers.has("orderly_official$announcement")).toBe(true);
  });
  it.each(["shared", "nested"])(
    "uses widget configuration for bell, cards, page and detail with a %s provider",
    async (mode) => {
      fixture.widgetConfigs = { announcement: { excludeOfficial: true } };
      const officialRow = { ...row(2), is_official: true };
      const officialArticle = { ...full(2), is_official: true };
      fixture.list.mockResolvedValue(response([row(), officialRow]));
      fixture.active.mockResolvedValue(
        activeResponse([full(), officialArticle]),
      );
      fixture.detail.mockResolvedValue(officialArticle);
      const nested = ({ children }: PropsWithChildren) => (
        <AnnouncementProvider>
          <AnnouncementProvider>{children}</AnnouncementProvider>
        </AnnouncementProvider>
      );
      const { result } = renderHook(
        () => ({
          source: useAnnouncementArticles(),
          cards: useAnnouncement(),
          page: useAnnouncementList({ page: 2, size: 20 }),
          detail: useAnnouncementDetail("2"),
        }),
        { wrapper: mode === "nested" ? nested : wrapper },
      );
      await settle();
      expect(
        result.current.source.articles.map((item) => item.announcement_id),
      ).toEqual([1]);
      expect(
        result.current.cards.cardTips?.map((item) => item.announcement_id),
      ).toEqual([1]);
      expect(
        result.current.page.articles.map((item) => item.announcement_id),
      ).toEqual([1]);
      expect(result.current.detail.article).toBeUndefined();
      expect(fixture.list).toHaveBeenCalledWith(
        "https://api.example/v2/public/announcement",
        { broker_id: "a", exclude_official: "true", page: "2", size: "20" },
      );
      expect(fixture.active).toHaveBeenCalledTimes(1);
      expect(fixture.active.mock.calls[0][1]).toMatchObject({
        broker_id: "a",
        exclude_official: "true",
      });
      expect(fixture.handlers.has("orderly_official$announcement")).toBe(false);
    },
  );
  it("uses widget configuration for standalone announcement hooks", async () => {
    fixture.widgetConfigs = { announcement: { excludeOfficial: true } };
    fixture.list.mockResolvedValue(response([{ ...row(), is_official: true }]));
    fixture.active.mockResolvedValue(
      activeResponse([{ ...full(), is_official: true }]),
    );
    const { result } = renderHook(() => useAnnouncement());
    await settle();
    expect(result.current.tips).toEqual([]);
    expect(result.current.cardTips).toEqual([]);
    expect(fixture.list.mock.calls[0][1]).toMatchObject({
      broker_id: "a",
      exclude_official: "true",
    });
    expect(fixture.active.mock.calls[0][1]).toMatchObject({
      broker_id: "a",
      exclude_official: "true",
    });
    expect(fixture.handlers.has("orderly_official$announcement")).toBe(false);
    expect(fixture.handlers.has("a$announcement")).toBe(true);
  });
  it("excludes official details even if the detail endpoint returns one", async () => {
    fixture.widgetConfigs = { announcement: { excludeOfficial: true } };
    fixture.detail.mockResolvedValue({ ...full(), is_official: true });
    const { result } = renderHook(
      () => ({
        detail: useAnnouncementDetail("1"),
        value: useAnnouncementArticles(),
      }),
      { wrapper },
    );
    await settle();
    expect(result.current.detail.article).toBeUndefined();
    expect(result.current.detail.status).toBe("ready");
    expect(fixture.handlers.has("orderly_official$announcement")).toBe(false);
    expect(fixture.detail.mock.calls[0][1]).not.toHaveProperty(
      "exclude_official",
    );
  });
  it("filters listings by English tickers across lists, cards and direct details", async () => {
    const listing = {
      ...row(),
      category: "LISTINGS" as const,
      translations: {
        en: { title: "$BTC and $UNKNOWN listing" },
        ja: { title: "Other title" },
      },
    };
    fixture.list.mockResolvedValue(response([listing]));
    fixture.active.mockResolvedValue(activeResponse([]));
    fixture.detail.mockResolvedValue({
      ...listing,
      is_official: false,
      translations: {
        en: { title: "$BTC and $UNKNOWN listing", content: "Body" },
      },
    });
    const { result } = renderHook(
      () => ({
        value: useAnnouncementArticles(),
        detail: useAnnouncementDetail("1"),
      }),
      { wrapper },
    );
    await settle();
    expect(result.current.value.articles).toEqual([]);
    expect(result.current.value.scaffoldState?.cardTips).toEqual([]);
    expect(result.current.detail.article).toBeUndefined();
  });
  it("refreshes mounted detail after an edit and removes its body on unpublish", async () => {
    const { result } = renderHook(
      () => ({
        value: useAnnouncementArticles(),
        detail: useAnnouncementDetail("1"),
      }),
      { wrapper },
    );
    await settle();
    fixture.list.mockResolvedValue(response([row(1, 20)]));
    fixture.detail.mockResolvedValue({
      ...full(1, 20),
      translations: { en: { title: "Changed", content: "Updated body" } },
    });
    await push(1, 20);
    expect(result.current.detail.article?.content).toBe("Updated body");
    fixture.list.mockResolvedValue(response([]));
    fixture.active.mockResolvedValue(activeResponse([]));
    fixture.detail.mockRejectedValue({ status: 404 });
    await push(1, 30);
    expect(result.current.detail.article).toBeUndefined();
    expect(result.current.detail.status).toBe("ready");
  });
  it("revalidates on public reconnect, foreground, online and hourly ticks without reminding", async () => {
    vi.useFakeTimers();
    fixture.active.mockResolvedValueOnce(activeResponse([]));
    const { result } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    fixture.active.mockImplementation(async () =>
      activeResponse([full(2, 20)]),
    );
    await act(async () =>
      fixture.connection?.({ type: "open", isPrivate: true }),
    );
    expect(fixture.list).toHaveBeenCalledTimes(1);
    await act(async () =>
      fixture.connection?.({
        type: "open",
        isPrivate: false,
        isReconnect: true,
      }),
    );
    await act(async () => window.dispatchEvent(new Event("focus")));
    await act(async () => window.dispatchEvent(new Event("online")));
    await act(async () =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    });
    expect(fixture.list).toHaveBeenCalledTimes(4);
    expect(result.current.scaffoldState).toMatchObject({
      hasUnread: false,
      showAnnouncement: false,
    });
    expect(result.current.scaffoldState?.cardTips?.[0].announcement_id).toBe(2);
  });
  it("shares a 60-second foreground window across focus, visibility and pageshow", async () => {
    vi.useFakeTimers();
    renderHook(() => useAnnouncementList({ page: 1, size: 20 }), { wrapper });
    await settle();
    const foreground = async () => {
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pageshow"));
      });
    };
    expect(fixture.list).toHaveBeenCalledTimes(2);
    expect(fixture.active).toHaveBeenCalledTimes(1);

    await foreground();
    await act(async () => vi.advanceTimersByTimeAsync(59_999));
    await foreground();
    expect(fixture.list).toHaveBeenCalledTimes(2);
    expect(fixture.active).toHaveBeenCalledTimes(1);

    await act(async () => vi.advanceTimersByTimeAsync(1));
    await foreground();
    expect(fixture.list).toHaveBeenCalledTimes(4);
    expect(fixture.active).toHaveBeenCalledTimes(2);
    await foreground();
    expect(fixture.list).toHaveBeenCalledTimes(4);

    // Expiry alone does not schedule another request.
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(fixture.active).toHaveBeenCalledTimes(2);
    await foreground();
    expect(fixture.list).toHaveBeenCalledTimes(6);
    expect(fixture.active).toHaveBeenCalledTimes(3);
  });
  it("ignores foreground events while hidden without consuming the refresh window", async () => {
    vi.useFakeTimers();
    renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    const visibility = vi.spyOn(document, "visibilityState", "get");
    try {
      visibility.mockReturnValue("hidden");
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(fixture.list).toHaveBeenCalledTimes(1);
      visibility.mockReturnValue("visible");
      await act(async () =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
      expect(fixture.list).toHaveBeenCalledTimes(2);
    } finally {
      visibility.mockRestore();
    }
  });
  it("refreshes immediately for WebSocket updates and restarts foreground freshness", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(
      () => ({
        source: useAnnouncementArticles(),
        page: useAnnouncementList(),
      }),
      { wrapper },
    );
    await settle();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    fixture.list.mockResolvedValue(response([row(1, 20)]));
    await push(1, 20);
    expect(fixture.list).toHaveBeenCalledTimes(4);
    expect(fixture.active).toHaveBeenCalledTimes(2);
    expect(fixture.detail).toHaveBeenCalledTimes(1);
    expect(result.current.page.articles[0].updated_time).toBe(20);
    expect(result.current.source.scaffoldState?.hasUnread).toBe(true);

    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(fixture.list).toHaveBeenCalledTimes(4);
    await push(1, 30);
    expect(fixture.list).toHaveBeenCalledTimes(6);
    expect(fixture.active).toHaveBeenCalledTimes(3);
    expect(fixture.detail).toHaveBeenCalledTimes(2);
  });
  it("does not queue a second foreground refresh while requests are pending", async () => {
    vi.useFakeTimers();
    renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    let finish!: (data: ReturnType<typeof response>) => void;
    fixture.list.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await act(async () => window.dispatchEvent(new Event("focus")));
    await act(async () =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await act(async () => window.dispatchEvent(new Event("pageshow")));
    await act(async () => finish(response()));
    expect(fixture.list).toHaveBeenCalledTimes(2);
    expect(fixture.active).toHaveBeenCalledTimes(2);
  });
  it("cleans up subscriptions, timers and connection listeners", async () => {
    vi.useFakeTimers();
    const { unmount } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    const connection = fixture.connection;
    unmount();
    expect(fixture.handlers.size).toBe(0);
    expect(fixture.ws.off).toHaveBeenCalledWith("status:change", connection);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("retains the dataAdapter customization point", async () => {
    fixture.context = {
      dataAdapter: { announcementList: (rows) => [row(9), ...rows] },
    };
    const { result } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    expect(result.current.articles.map((item) => item.announcement_id)).toEqual(
      [9, 1],
    );
  });
  it("reapplies an updated dataAdapter without waiting for a push or hourly refresh", async () => {
    const { result, rerender } = renderHook(useAnnouncementArticles, {
      wrapper,
    });
    await settle();
    expect(result.current.articles).toHaveLength(1);
    fixture.context = { dataAdapter: { announcementList: () => [] } };
    rerender();
    await settle();
    expect(result.current.articles).toEqual([]);
    expect(result.current.scaffoldState?.tips).toEqual([]);
  });
  it("remains usable after StrictMode's effect cleanup and restart", async () => {
    const strict = ({ children }: PropsWithChildren) => (
      <StrictMode>
        <AnnouncementProvider>{children}</AnnouncementProvider>
      </StrictMode>
    );
    const { result } = renderHook(useAnnouncementArticles, { wrapper: strict });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.articles).toHaveLength(1);
  });
  it("does not request or subscribe when an external article source owns the scope", async () => {
    const value = {
      articles: [],
      status: "ready" as const,
      refresh: vi.fn(),
      retry: vi.fn(),
    };
    const external = ({ children }: PropsWithChildren) => (
      <AnnouncementArticlesContext.Provider value={value}>
        <AnnouncementProvider>{children}</AnnouncementProvider>
      </AnnouncementArticlesContext.Provider>
    );
    renderHook(useAnnouncementArticles, { wrapper: external });
    await settle();
    expect(fixture.list).not.toHaveBeenCalled();
    expect(fixture.ws.subscribe).not.toHaveBeenCalled();
  });
});

describe("legacy maintenance source", () => {
  it("includes maintenance in the public hook's reading list and expires only ordinary cards", async () => {
    vi.useFakeTimers();
    fixture.maintenance = {
      startTime: 10,
      endTime: 20,
      status: 0,
      brokerName: "Broker",
    };
    const { result } = renderHook(() => useAnnouncement(), { wrapper });
    await settle();
    expect(result.current.tips.map((item) => item.announcement_id)).toEqual([
      "-1",
      1,
    ]);
    expect(
      result.current.cardTips?.some((item) => item.announcement_id === "-1"),
    ).toBe(true);
    act(() => result.current.closeTips());
    expect(result.current.showAnnouncement).toBe(false);
    expect(result.current.tips).toHaveLength(2);
    fixture.list.mockResolvedValue(
      response([
        { ...row(1, 20), notification_card_end_time: Date.now() + 1000 },
      ]),
    );
    fixture.active.mockResolvedValue(
      activeResponse([
        { ...full(1, 20), notification_card_end_time: Date.now() + 1000 },
      ]),
    );
    await push(1, 20);
    expect(result.current.showAnnouncement).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(
      result.current.cardTips?.map((item) => item.announcement_id),
    ).toEqual(["-1"]);
    expect(result.current.tips.map((item) => item.announcement_id)).toEqual([
      1,
      "-1",
    ]);
    expect(result.current.hasUnread).toBe(true);
    act(() => result.current.openMessageCenter?.());
    expect(result.current.showAnnouncement).toBe(false);
    expect(result.current.hasUnread).toBe(false);
    expect(result.current.tips).toHaveLength(2);
    expect(fixture.ws.subscribe).toHaveBeenCalledTimes(2);
  });
  it("keeps past maintenance times at status zero and clears only when a time is reset", async () => {
    fixture.maintenance = {
      startTime: 10,
      endTime: 20,
      status: 0,
      brokerName: "Broker",
    };
    const { result, rerender } = renderHook(useMaintenanceAnnouncement);
    await settle();
    expect(result.current.tips).toHaveLength(1);
    expect(result.current.showAnnouncement).toBe(true);
    act(() => result.current.closeTips());
    expect(result.current.tips).toHaveLength(1);
    expect(result.current.showAnnouncement).toBe(false);
    fixture.maintenance = {
      ...fixture.maintenance,
      startTime: 30,
      endTime: 40,
    };
    rerender();
    await settle();
    expect(result.current.showAnnouncement).toBe(true);
    fixture.maintenance = { ...fixture.maintenance, startTime: 0 };
    rerender();
    expect(result.current.tips).toEqual([]);
    expect(fixture.list).not.toHaveBeenCalled();
    expect(fixture.ws.subscribe).not.toHaveBeenCalled();
  });
});

describe("v1.5 public reads", () => {
  it("requests server pages separately from the bell and preserves total after market filtering", async () => {
    fixture.list.mockImplementation(async (_url, params) =>
      params.size === "5"
        ? response([row(9)])
        : {
            ...response([
              {
                ...row(22),
                category: "LISTINGS",
                translations: { en: { title: "$UNKNOWN listing" } },
              },
            ]),
            meta: { total: 81, records_per_page: 10, current_page: 2 },
            last_updated_time: 900,
          },
    );
    const { result } = renderHook(
      () => useAnnouncementList({ category: "listing", page: 2, size: 20 }),
      { wrapper },
    );
    await settle();
    expect(fixture.list).toHaveBeenCalledWith(
      "https://api.example/v2/public/announcement",
      {
        broker_id: "a",
        exclude_official: "false",
        category: "LISTINGS",
        page: "2",
        size: "20",
      },
    );
    expect(result.current).toMatchObject({
      articles: [],
      total: 81,
      meta: { total: 81, records_per_page: 10, current_page: 2 },
      status: "ready",
    });
    expect(fixture.active).toHaveBeenCalledWith(
      "https://api.example/v2/public/announcement/active",
      {
        broker_id: "a",
        exclude_official: "false",
        locale: "en",
      },
    );
  });
  it("keeps server totals when an adapter injects or removes current-page rows", async () => {
    fixture.list.mockResolvedValue({
      ...response([row(1)]),
      meta: { total: 81, records_per_page: 20, current_page: 1 },
    });
    fixture.context = {
      dataAdapter: { announcementList: () => [row(99), row(98)] },
    };
    const { result } = renderHook(() => useAnnouncementList({ page: 2 }), {
      wrapper,
    });
    await settle();
    expect(result.current.total).toBe(81);
    expect(result.current.articles.map((item) => item.announcement_id)).toEqual(
      [99, 98],
    );
  });
  it("does not let a late page or category response overwrite the selected query", async () => {
    let finish!: (data: ReturnType<typeof response>) => void;
    fixture.list.mockImplementation(async (_url, params) =>
      params.category === "CAMPAIGN"
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : response([row(33)]),
    );
    const { result, rerender } = renderHook(
      ({ category }) => useAnnouncementList({ category, page: 2 }),
      {
        wrapper,
        initialProps: { category: "campaign" as "campaign" | "legal" },
      },
    );
    await settle();
    rerender({ category: "legal" });
    await settle();
    expect(result.current.articles[0].announcement_id).toBe(33);
    await act(async () => finish(response([row(11)])));
    expect(result.current.articles[0].announcement_id).toBe(33);
  });
  it("shares one page request for multiple consumers and does not refresh unmounted queries", async () => {
    const { result, rerender, unmount } = renderHook(
      ({ enabled }) => ({
        a: useAnnouncementList({ page: 2 }, enabled),
        b: useAnnouncementList({ page: 2 }, enabled),
      }),
      { wrapper, initialProps: { enabled: true } },
    );
    await settle();
    expect(result.current.a.articles).toEqual(result.current.b.articles);
    expect(
      fixture.list.mock.calls.filter(([, params]) => params.size === "20"),
    ).toHaveLength(1);
    rerender({ enabled: false });
    await push(1, 20);
    expect(
      fixture.list.mock.calls.filter(([, params]) => params.size === "20"),
    ).toHaveLength(1);
    unmount();
    expect(fixture.handlers.size).toBe(0);
  });
  it("loads more than ten card bodies in one active request without detail fetches", async () => {
    fixture.active.mockResolvedValue(
      activeResponse(Array.from({ length: 15 }, (_, id) => full(id + 1))),
    );
    const { result } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    expect(result.current.scaffoldState?.cardTips).toHaveLength(15);
    expect(
      result.current.scaffoldState?.cardTips?.every(
        (item) => item.message === "English body",
      ),
    ).toBe(true);
    for (let id = 1; id <= 15; id++)
      act(() => result.current.scaffoldState?.onCurrentChange?.(id));
    expect(fixture.active).toHaveBeenCalledTimes(1);
    expect(fixture.detail).not.toHaveBeenCalled();
  });
  it("refetches active for language changes and ignores the previous language response", async () => {
    let english!: (data: ReturnType<typeof activeResponse>) => void;
    fixture.active.mockImplementation(async (_url, params) =>
      params.locale === "en"
        ? new Promise((resolve) => {
            english = resolve;
          })
        : activeResponse([full()]),
    );
    const { result, rerender } = renderHook(useAnnouncementArticles, {
      wrapper,
    });
    await settle();
    fixture.locale = "ja";
    rerender();
    await settle();
    expect(result.current.scaffoldState?.cardTips?.[0]).toMatchObject({
      title: "日本語タイトル",
      message: "日本語本文",
    });
    await act(async () => english(activeResponse([full(99)])));
    expect(result.current.scaffoldState?.cardTips?.[0].announcement_id).toBe(1);
    expect(fixture.list).toHaveBeenCalledTimes(1);
  });
  it("falls back the complete card to English for an incomplete translation", async () => {
    fixture.locale = "ja";
    const incomplete = full();
    incomplete.translations.ja!.content = " ";
    fixture.active.mockResolvedValue(activeResponse([incomplete]));
    const { result } = renderHook(useAnnouncementArticles, { wrapper });
    await settle();
    expect(result.current.scaffoldState?.cardTips?.[0]).toMatchObject({
      title: "English title",
      message: "English body",
    });
  });
  it.each(["ar", "tc", "ru", "jp"])(
    "uses English for unsupported content locale %s",
    async (language) => {
      fixture.locale = language;
      renderHook(useAnnouncementArticles, { wrapper });
      await settle();
      expect(fixture.active.mock.calls[0][1].locale).toBe("en");
    },
  );
  it("does not treat active's locale-trimmed translations as a complete detail cache", async () => {
    fixture.active.mockResolvedValue(
      activeResponse([
        { ...full(), translations: { en: full().translations.en } },
      ]),
    );
    const { result, rerender } = renderHook(
      ({ id }: { id?: string }) => useAnnouncementDetail(id),
      { wrapper, initialProps: { id: undefined } },
    );
    await settle();
    fixture.locale = "ja";
    rerender({ id: "1" });
    await settle();
    expect(result.current.article?.content).toBe("日本語本文");
    expect(fixture.detail).toHaveBeenCalledTimes(1);
  });
  it("keeps other-page direct details after a bell refresh, then removes them on a verified push", async () => {
    fixture.list.mockResolvedValue({
      ...response([row(2)]),
      meta: { total: 40, records_per_page: 20, current_page: 1 },
    });
    const { result } = renderHook(
      () => ({
        source: useAnnouncementArticles(),
        detail: useAnnouncementDetail("1"),
        page: useAnnouncementList({ page: 2 }),
      }),
      { wrapper },
    );
    await settle();
    await act(async () => result.current.source.refresh());
    expect(result.current.detail.article?.content).toBe("English body");
    fixture.detail.mockRejectedValue({ status: 404 });
    await push(1, 20);
    expect(result.current.detail.article).toBeUndefined();
    expect(result.current.source.scaffoldState?.cardTips).toEqual([]);
    expect(result.current.source.scaffoldState?.hasUnread).toBe(false);
  });
  it("revalidates an open detail on foreground recovery without relying on page membership", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useAnnouncementDetail("1"), {
      wrapper,
    });
    await settle();
    fixture.detail.mockRejectedValue({ status: 404 });
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(result.current.article).toBeUndefined();
    expect(result.current.status).toBe("ready");
  });
  it("paginates custom in-memory contexts without starting a production source", async () => {
    const articles = Array.from({ length: 30 }, (_, index) =>
      localizeArticle(full(index + 1), "en"),
    );
    const custom = ({ children }: PropsWithChildren) => (
      <AnnouncementArticlesContext.Provider
        value={{ articles, status: "ready", refresh: vi.fn(), retry: vi.fn() }}
      >
        {children}
      </AnnouncementArticlesContext.Provider>
    );
    const { result } = renderHook(
      () => useAnnouncementList({ page: 2, size: 20 }),
      { wrapper: custom },
    );
    expect(result.current.total).toBe(30);
    expect(result.current.articles[0].announcement_id).toBe(21);
    expect(fixture.list).not.toHaveBeenCalled();
    expect(fixture.active).not.toHaveBeenCalled();
  });
  it("uses the new reads for a standalone hook without a provider", async () => {
    const { result } = renderHook(() => useAnnouncement());
    await settle();
    expect(result.current.cardTips?.[0].message).toBe("English body");
    expect(fixture.list.mock.calls[0][1]).toMatchObject({
      page: "1",
      size: "5",
    });
    expect(fixture.active).toHaveBeenCalledTimes(1);
    expect(fixture.detail).not.toHaveBeenCalled();
  });
});

describe("active-card loading lifecycle", () => {
  it("opens with the active article body before any push and leaves the bell unread state alone", async () => {
    const { result } = renderHook(useAnnouncement, { wrapper });
    await settle();
    expect(result.current).toMatchObject({
      showAnnouncement: true,
      hasUnread: false,
      cardTips: [{ title: "English title", message: "English body" }],
    });
    expect(fixture.detail).not.toHaveBeenCalled();
  });

  it("opens after retrying an unsuccessful initial active request", async () => {
    vi.useFakeTimers();
    fixture.active.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(useAnnouncement, { wrapper });
    await settle();
    expect(result.current).toMatchObject({
      cardStatus: "error",
      showAnnouncement: false,
    });
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(result.current).toMatchObject({
      cardStatus: "ready",
      showAnnouncement: true,
      hasUnread: false,
    });
    expect(fixture.list).toHaveBeenCalledTimes(1);
  });

  it.each([
    "empty",
    "expired",
    "no deadline",
    "hidden source",
    "filtered market",
  ] as const)(
    "keeps the initial carousel closed when the active response is %s",
    async (kind) => {
      const listing = full();
      listing.category = "LISTINGS";
      listing.translations.en.title = "$ETH listing";
      const rows = {
        empty: [],
        expired: [{ ...full(), notification_card_end_time: Date.now() }],
        "no deadline": [{ ...full(), notification_card_end_time: null }],
        "hidden source": [{ ...full(), is_official: true }],
        "filtered market": [listing],
      }[kind];
      if (kind === "hidden source")
        fixture.widgetConfigs = { announcement: { excludeOfficial: true } };
      fixture.active.mockResolvedValue(activeResponse(rows));
      const { result } = renderHook(useAnnouncement, { wrapper });
      await settle();
      expect(result.current).toMatchObject({
        cardStatus: "ready",
        showAnnouncement: false,
        hasUnread: false,
      });
    },
  );

  it("rechecks initial listing cards when the market list becomes ready", async () => {
    fixture.markets = [];
    const listing = full();
    listing.category = "LISTINGS";
    listing.translations.en.title = "$ETH listing";
    fixture.active.mockResolvedValue(activeResponse([listing]));
    const { result, rerender } = renderHook(useAnnouncement, { wrapper });
    await settle();
    expect(result.current).toMatchObject({
      cardStatus: "ready",
      showAnnouncement: false,
      cardTips: [],
    });
    fixture.markets = [{ symbol: "PERP_ETH_USDC" }];
    rerender();
    expect(result.current).toMatchObject({
      showAnnouncement: true,
      hasUnread: false,
      cardTips: [{ title: "$ETH listing", message: "English body" }],
    });
    expect(fixture.active).toHaveBeenCalledTimes(1);
  });

  it("keeps an initial listing pending when a campaign is shown and closed first", async () => {
    fixture.markets = [];
    const listing: AnnouncementArticle = {
      ...full(2),
      category: "LISTINGS",
      translations: { en: { title: "$ETH listing", content: "Listing body" } },
    };
    fixture.active.mockResolvedValue(activeResponse([full(), listing]));
    const { result, rerender } = renderHook(useAnnouncement, { wrapper });
    await settle();
    expect(result.current.showAnnouncement).toBe(true);
    expect(
      result.current.cardTips?.map((card) => card.announcement_id),
    ).toEqual([1]);
    act(() => result.current.closeTips());
    expect(result.current.showAnnouncement).toBe(false);

    fixture.markets = [{ symbol: "PERP_ETH_USDC" }];
    rerender();
    expect(result.current.showAnnouncement).toBe(true);
    expect(result.current.hasUnread).toBe(false);
    expect(fixture.active).toHaveBeenCalledTimes(1);
  });

  it("keeps a recovered card eligible for its push after the bell opens with the carousel closed", async () => {
    fixture.active.mockResolvedValueOnce(activeResponse([]));
    const { result } = renderHook(useAnnouncement, { wrapper });
    await settle();
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(
      result.current.cardTips?.map((card) => card.announcement_id),
    ).toEqual([1]);
    expect(result.current.showAnnouncement).toBe(false);

    act(() => result.current.openMessageCenter?.());
    await push(1, 10);
    expect(result.current.showAnnouncement).toBe(true);
    expect(result.current.hasUnread).toBe(true);
  });

  it("does not dismiss a card hidden by hideTips when opening the bell", async () => {
    const hidden = renderHook(() => useAnnouncement({ hideTips: true }), {
      wrapper,
    });
    await settle();
    expect(hidden.result.current.showAnnouncement).toBe(false);
    act(() => hidden.result.current.openMessageCenter?.());
    hidden.unmount();

    const visible = renderHook(useAnnouncement, { wrapper });
    await settle();
    expect(visible.result.current.showAnnouncement).toBe(true);
  });

  it("dismisses ordinary cards shown in a carousel opened by maintenance", async () => {
    fixture.active.mockResolvedValueOnce(activeResponse([]));
    const { result, rerender } = renderHook(useAnnouncement, { wrapper });
    await settle();
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(result.current.showAnnouncement).toBe(false);
    fixture.maintenance = { startTime: 10, endTime: 20 };
    rerender();
    await settle();
    expect(result.current.showAnnouncement).toBe(true);
    expect(
      result.current.cardTips?.map((card) => card.announcement_id),
    ).toEqual(["-1", 1]);

    act(() => result.current.closeTips());
    await push(1, 10);
    expect(result.current.showAnnouncement).toBe(false);
  });

  it.each(["closeTips", "openMessageCenter"] as const)(
    "remembers all dismissed cards after %s, a locale change and a remount",
    async (action) => {
      fixture.active.mockResolvedValue(activeResponse([full(1, 20), full(2)]));
      const { result, rerender, unmount } = renderHook(useAnnouncement, {
        wrapper,
      });
      await settle();
      expect(result.current.showAnnouncement).toBe(true);
      act(() => result.current[action]?.());

      fixture.locale = "ja";
      rerender();
      await settle();
      expect(result.current.cardTips?.[0].message).toBe("日本語本文");
      expect(result.current.showAnnouncement).toBe(false);
      unmount();

      const remounted = renderHook(useAnnouncement, { wrapper });
      await settle();
      expect(remounted.result.current.showAnnouncement).toBe(false);
      await push(1, 20);
      expect(remounted.result.current.showAnnouncement).toBe(false);
      await push(2, 10);
      expect(remounted.result.current.showAnnouncement).toBe(false);

      fixture.active.mockResolvedValue(activeResponse([full(1, 21), full(2)]));
      await push(1, 21);
      expect(remounted.result.current.showAnnouncement).toBe(true);
    },
  );

  it("opens for a new publication even when a newer version of another card was dismissed", async () => {
    fixture.active.mockResolvedValue(activeResponse([full(1, 30)]));
    const { result } = renderHook(useAnnouncement, { wrapper });
    await settle();
    act(() => result.current.closeTips());
    fixture.active.mockResolvedValue(
      activeResponse([full(1, 30), full(2, 20)]),
    );
    await push(2, 20);
    expect(result.current.showAnnouncement).toBe(true);
  });

  it("keeps dismissed versions scoped to the API environment and broker", async () => {
    const { result, rerender } = renderHook(useAnnouncement, { wrapper });
    await settle();
    act(() => result.current.closeTips());
    fixture.brokerId = "b";
    rerender();
    await settle();
    expect(result.current.showAnnouncement).toBe(true);
    act(() => result.current.closeTips());

    fixture.apiBaseUrl = "https://testnet.example";
    rerender();
    await settle();
    expect(result.current.showAnnouncement).toBe(true);

    fixture.apiBaseUrl = "https://api.example";
    fixture.brokerId = "a";
    rerender();
    await settle();
    expect(result.current.showAnnouncement).toBe(false);
  });

  it("dismisses the last visible card when the bell opens during a locale read", async () => {
    const { result, rerender, unmount } = renderHook(useAnnouncement, {
      wrapper,
    });
    await settle();
    expect(result.current.showAnnouncement).toBe(true);

    let finish!: (data: ReturnType<typeof activeResponse>) => void;
    fixture.active.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fixture.locale = "ja";
    rerender();
    expect(result.current.cardStatus).toBe("loading");
    act(() => result.current.openMessageCenter?.());
    await act(async () => finish(activeResponse()));
    expect(result.current.showAnnouncement).toBe(false);
    unmount();

    const remounted = renderHook(useAnnouncement, { wrapper });
    await settle();
    expect(remounted.result.current.showAnnouncement).toBe(false);
  });

  it("preserves an open carousel across an asynchronous language change", async () => {
    const { result, rerender } = renderHook(() => useAnnouncement(), {
      wrapper,
    });
    await settle();
    await push(1, 20);
    expect(result.current.showAnnouncement).toBe(true);
    let finish!: (data: ReturnType<typeof activeResponse>) => void;
    fixture.active.mockImplementation(
      async () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fixture.locale = "ja";
    rerender();
    await settle();
    expect(result.current.cardStatus).toBe("loading");
    await act(async () => finish(activeResponse([full(1, 20)])));
    expect(result.current.showAnnouncement).toBe(true);
    expect(result.current.cardTips?.[0].message).toBe("日本語本文");
  });
});

describe("independent page retries", () => {
  it("retries an errored page without refetching the bell or active cards", async () => {
    vi.useFakeTimers();
    let failed = false;
    fixture.list.mockImplementation(async (_url, params) => {
      if (params.size === "20" && !failed) {
        failed = true;
        throw new Error("offline");
      }
      return {
        ...response([row()]),
        meta: { total: 42, records_per_page: 20, current_page: 1 },
      };
    });
    const { result } = renderHook(() => useAnnouncementList({ page: 2 }), {
      wrapper,
    });
    await settle();
    expect(result.current.status).toBe("error");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current).toMatchObject({ status: "ready", total: 42 });
    expect(
      fixture.list.mock.calls.filter(([, params]) => params.size === "5"),
    ).toHaveLength(1);
    expect(fixture.active).toHaveBeenCalledTimes(1);
  });
  it("retries the bell without refetching a healthy page or active cards", async () => {
    const { result } = renderHook(
      () => ({
        source: useAnnouncementArticles(),
        page: useAnnouncementList({ page: 2 }),
      }),
      { wrapper },
    );
    await settle();
    await act(async () => result.current.source.retry());
    expect(
      fixture.list.mock.calls.filter(([, params]) => params.size === "20"),
    ).toHaveLength(1);
    expect(fixture.active).toHaveBeenCalledTimes(1);
    expect(
      fixture.list.mock.calls.filter(([, params]) => params.size === "5"),
    ).toHaveLength(2);
  });
});
