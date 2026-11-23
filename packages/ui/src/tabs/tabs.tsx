import React, {
  FC,
  PropsWithChildren,
  createContext,
  useEffect,
  ReactNode,
  useState,
  useContext,
  ReactElement,
  useMemo,
  useCallback,
} from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cnBase, VariantProps } from "tailwind-variants";
import { Flex } from "../flex";
import { useDocumentDirection } from "../hooks";
import { useOrderlyTheme } from "../provider/orderlyThemeContext";
import { ScrollIndicator } from "../scrollIndicator";
import {
  TabsBase,
  TabsList,
  TabsContent,
  TabsTrigger,
  tabsVariants,
} from "./tabsBase";

type TabConfig = {
  title: ReactNode;
  icon?: ReactElement;
  testid?: string;
  value: string;
  content: ReactNode;
  order: readonly number[];
  collapsed?: boolean;
  className?: string;
  classNames?: {
    content?: string;
    trigger?: string;
  };
  style?: React.CSSProperties;
};

interface TabsContextState {
  registerTab: (tab: TabConfig) => void;
  unregisterTab: (value: string) => void;
}

const TabsContext = createContext<TabsContextState>({} as TabsContextState);
const rootOrder: readonly number[] = [];
const TabOrderContext = createContext(rootOrder);

function TabOrderProvider({
  index,
  children,
}: PropsWithChildren<{ index: number }>) {
  const parentOrder = useContext(TabOrderContext);
  const order = useMemo(() => [...parentOrder, index], [parentOrder, index]);
  return (
    <TabOrderContext.Provider value={order}>
      {children}
    </TabOrderContext.Provider>
  );
}

function compareTabOrder(a: TabConfig, b: TabConfig): number {
  for (
    let index = 0;
    index < Math.min(a.order.length, b.order.length);
    index++
  ) {
    const difference = a.order[index] - b.order[index];
    if (difference !== 0) {
      return difference;
    }
  }
  return a.order.length - b.order.length;
}

/** Preserve declaration order for panels rendered inside a wrapper component. */
const TabPanelGroup = React.memo(function PanelGroup({
  children,
}: PropsWithChildren) {
  return (
    <>
      {React.Children.map(children, (child, index) => {
        if (!React.isValidElement<{ children?: ReactNode }>(child)) {
          return child;
        }
        return (
          <TabOrderProvider index={index}>
            {child.type === React.Fragment ? (
              <TabPanelGroup>{child.props.children}</TabPanelGroup>
            ) : (
              child
            )}
          </TabOrderProvider>
        );
      })}
    </>
  );
});

function useResolvedTabsDir(
  propDir: React.ComponentProps<typeof TabsPrimitive.Root>["dir"],
): NonNullable<React.ComponentProps<typeof TabsPrimitive.Root>["dir"]> {
  const fromDocument = useDocumentDirection();
  return propDir ?? fromDocument;
}

type TabsProps<T = string> = {
  defaultValue?: T;
  value?: T;
  // onChange?: (value: T) => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  classNames?: {
    tabsListContainer?: string;
    tabsList?: string;
    tabsContent?: string;
    scrollIndicator?: string;
    trigger?: string;
  };
  contentVisible?: boolean;
  showScrollIndicator?: boolean;
} & TabsPrimitive.TabsProps &
  VariantProps<typeof tabsVariants>;

const Tabs: FC<TabsProps> = (props) => {
  const { getComponentTheme } = useOrderlyTheme();
  const {
    children,
    classNames,
    contentVisible = true,
    variant,
    showScrollIndicator,
    value,
    dir: dirProp,
    ...rest
  } = props;

  /** Tab bar layout + keyboard nav: honor explicit `dir` or fall back to the document (`html`). */
  const dir = useResolvedTabsDir(dirProp);

  const tabsOverrides = getComponentTheme("tabs", {
    variant: variant ?? "contained",
  });

  const tabsVariant = tabsOverrides.variant;

  const [tabList, setTabList] = useState(() => new Map<string, TabConfig>());
  const orderedTabs = useMemo(
    () => Array.from(tabList.values()).sort(compareTabOrder),
    [tabList],
  );

  const registerTab = useCallback((config: TabConfig) => {
    setTabList((prev) => new Map(prev).set(String(config.value), config));
  }, []);

  const unregisterTab = useCallback((value: string) => {
    setTabList((prev) => {
      const newTabList = new Map(prev);
      newTabList.delete(String(value));
      return newTabList;
    });
  }, []);

  const memoizedValue = useMemo<TabsContextState>(
    () => ({ registerTab, unregisterTab }),
    [registerTab, unregisterTab],
  );

  const renderTabsList = () => {
    const tabsList = (
      <TabsList
        variant={tabsVariant}
        size={rest.size}
        className={cnBase("oui-flex-1 oui-border-0", classNames?.tabsList)}
      >
        {orderedTabs.map((tab) => {
          return (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              icon={tab.icon}
              variant={tabsVariant}
              size={rest.size}
              data-testid={tab.testid}
              className={cnBase(classNames?.trigger, tab.classNames?.trigger)}
            >
              {tab.title}
            </TabsTrigger>
          );
        })}
      </TabsList>
    );

    if (showScrollIndicator) {
      return (
        <ScrollIndicator className={classNames?.scrollIndicator}>
          {tabsList}
        </ScrollIndicator>
      );
    }

    return tabsList;
  };

  return (
    <TabsContext.Provider value={memoizedValue}>
      <TabOrderContext.Provider value={rootOrder}>
        <TabPanelGroup>{children}</TabPanelGroup>
      </TabOrderContext.Provider>
      <TabsBase value={value} {...rest} dir={dir}>
        <Flex
          justify="between"
          itemAlign="center"
          width="100%"
          className={cnBase(
            tabsVariant !== "contained" && "oui-border-b oui-border-b-line-6",
            classNames?.tabsListContainer,
          )}
        >
          {props.leading}
          {renderTabsList()}
          {props.trailing}
        </Flex>
        {contentVisible &&
          orderedTabs.map((tab) => {
            return (
              <TabsContent
                key={tab.value}
                value={tab.value}
                className={cnBase(classNames?.tabsContent, tab.className)}
                style={tab.style}
              >
                {tab.content}
              </TabsContent>
            );
          })}
      </TabsBase>
    </TabsContext.Provider>
  );
};

Tabs.displayName = "Tabs";

export interface TabPanelProps {
  value: any;
  title: string | React.ReactNode;
  icon?: React.ReactElement;
  testid?: string;
  className?: string;
  classNames?: {
    content?: string;
    trigger?: string;
  };
  style?: React.CSSProperties;
}

const TabPanel: FC<PropsWithChildren<TabPanelProps>> = (props) => {
  const { title, value, icon, style, testid, children, className, classNames } =
    props;

  const { registerTab, unregisterTab } = useContext(TabsContext);
  const order = useContext(TabOrderContext);

  useEffect(() => () => unregisterTab(value), [unregisterTab, value]);

  useEffect(() => {
    registerTab({
      title,
      value,
      icon,
      testid,
      className,
      classNames,
      style,
      content: children,
      order,
    });
  }, [
    registerTab,
    children,
    style,
    icon,
    testid,
    title,
    value,
    className,
    classNames,
    order,
  ]);

  return null;
};

if (process.env.NODE_ENV !== "production") {
  TabPanel.displayName = "TabPanel";
}

export { Tabs, TabPanel, TabPanelGroup };
