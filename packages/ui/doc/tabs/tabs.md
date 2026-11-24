# Tabs

`Tabs` displays its `TabPanel` children in declaration order. You can map an array of panels directly inside `Tabs`, including inside a fragment. Give each panel a stable `value` that is unique within the entire tab list. For mapped panels, use the same ID as the React `key`.

## Dynamic panels in a custom component

When a custom component renders several panels, put `TabPanelGroup` **inside that component**, around the list it renders. If the component currently returns a fragment around `items.map(...)`, replace that fragment with `TabPanelGroup`. This lets the group see each panel's position when an item is inserted or moved. A group around `<CustomPanels />` sees only one child.

```tsx
import type { ReactNode } from "react";
import { TabPanel, TabPanelGroup, Tabs } from "@orderly.network/ui";

type PanelItem = { id: string; title: string; content: ReactNode };

function CustomPanels({ items }: { items: PanelItem[] }) {
  return (
    <TabPanelGroup>
      {items.map(({ id, title, content }) => (
        <TabPanel key={id} value={id} title={title}>
          {content}
        </TabPanel>
      ))}
    </TabPanelGroup>
  );
}

export function AccountTabs({ items }: { items: PanelItem[] }) {
  return (
    <Tabs defaultValue="overview">
      <TabPanel value="overview" title="Overview">
        Account overview
      </TabPanel>
      <CustomPanels items={items} />
    </Tabs>
  );
}
```

The desktop and mobile Trading DataList plugin targets already group their panels. Plugins that supply `items` to those targets can simply provide the items in display order.
