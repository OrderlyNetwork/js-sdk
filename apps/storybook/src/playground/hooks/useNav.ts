import { useCallback } from "react";
import { parsePath, useNavigate } from "react-router";
import {
  generatePath,
  getLocalePathFromPathname,
  removeLangPrefix,
} from "@orderly.network/i18n";
import { PortfolioLeftSidebarPath } from "@orderly.network/portfolio";
import { RouteOption } from "@orderly.network/types";
import { PathEnum } from "../constant";
import { migratePredictionPath } from "../navigationPaths";
import { getPerpSymbol } from "../perpSymbolStorage";

// if href not equal to the route path, we need to convert it to the route path
const routeMap: Record<PropertyKey, PathEnum> = {
  [PortfolioLeftSidebarPath.FeeTier]: PathEnum.FeeTier,
  [PortfolioLeftSidebarPath.ApiKey]: PathEnum.ApiKey,
};

const isAnnouncementPath = (pathname: string) => {
  const path = removeLangPrefix(pathname);
  return (
    path === PathEnum.Announcement ||
    path.startsWith(`${PathEnum.Announcement}/`)
  );
};

export const useNav = () => {
  const navigate = useNavigate();

  const onRouteChange = useCallback(
    (option: RouteOption) => {
      if (option.target === "_blank") {
        window.open(option.href);
        return;
      }

      if (option.scope === "announcement") {
        const { pathname = "/", search, hash = "" } = parsePath(option.href);
        const path =
          pathname === "/"
            ? `${PathEnum.Perp}/${encodeURIComponent(getPerpSymbol())}`
            : routeMap[pathname] || pathname;
        // Announcement URLs include the complete query, including removals.
        const href = generatePath({ path, search: search || "?" });
        navigate(`${href}${hash}`, { replace: option.replace });
        return;
      }

      const path = migratePredictionPath(option.href);
      const mapped = routeMap[path] || path;
      const [pathnameAndSearch, ...hashParts] = mapped.split("#");
      const queryIndex = pathnameAndSearch.indexOf("?");
      const pathname =
        queryIndex < 0
          ? pathnameAndSearch
          : pathnameAndSearch.slice(0, queryIndex);
      const targetPath =
        pathname === "/"
          ? `${PathEnum.Perp}/${encodeURIComponent(getPerpSymbol())}`
          : pathname;
      const currentLocation =
        typeof window !== "undefined" ? window.location : undefined;
      const locale = currentLocation
        ? (getLocalePathFromPathname(currentLocation.pathname) ?? undefined)
        : undefined;
      let search =
        queryIndex < 0 ? undefined : pathnameAndSearch.slice(queryIndex);
      if (
        search === undefined &&
        currentLocation &&
        isAnnouncementPath(currentLocation.pathname) &&
        !isAnnouncementPath(targetPath)
      ) {
        const params = new URLSearchParams(currentLocation.search);
        for (const key of ["is_official", "category", "source", "page"]) {
          params.delete(key);
        }
        // A lone "?" prevents generatePath from inheriting the current query.
        search = `?${params}`;
      }
      const href = generatePath({ path: targetPath, locale, search });
      const hash = hashParts.length
        ? `#${hashParts.join("#")}`
        : (currentLocation?.hash ?? "");
      navigate(`${href}${hash}`, { replace: option.replace });
    },
    [navigate],
  );

  return { onRouteChange };
};
