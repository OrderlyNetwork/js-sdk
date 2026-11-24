// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import AnnouncementPage from "./page";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  onRouteChange: vi.fn(),
  layout: vi.fn().mockReturnValue(null),
}));

vi.mock("react-router", () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock("@orderly.network/i18n", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@orderly.network/ui", () => ({
  useScreen: () => ({ isMobile: true }),
  ChevronLeftIcon: () => null,
  Text: () => null,
}));
vi.mock("../../../components/layout/baseLayout", () => ({
  BaseLayout: mocks.layout,
}));
vi.mock("../../hooks/useNav", () => ({
  useNav: () => ({ onRouteChange: mocks.onRouteChange }),
}));
vi.mock("./announcement.widget", () => ({ AnnouncementWidget: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(
    { idx: 0 },
    "",
    "/en/announcement/article?is_official=true",
  );
});

function clickBack() {
  renderToStaticMarkup(<AnnouncementPage />);
  mocks.layout.mock.calls[0][0].topBar.props.children[0].props.onClick();
}

it("uses global navigation to return to trading on direct entry", () => {
  clickBack();
  expect(mocks.onRouteChange).toHaveBeenCalledExactlyOnceWith({
    href: "/",
    name: "trading",
  });
  expect(mocks.navigate).not.toHaveBeenCalled();
});

it("retains the existing history-back behavior", () => {
  window.history.replaceState({ idx: 1 }, "", "/en/announcement/article");
  clickBack();
  expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith(-1);
  expect(mocks.onRouteChange).not.toHaveBeenCalled();
});
