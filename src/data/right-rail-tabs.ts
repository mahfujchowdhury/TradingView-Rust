/*
 * Right-rail tab inventory.
 *
 * The component that consumes it (window/right-rail/RightRailTabs.tsx) is
 * hand-maintained.
 */
import type { IconName } from '../components/Icon';

export type Tab = {
  id: string;
  label: string;
  iconName: IconName | null;
  /** A function still to come: the button shows "— coming soon" and opens nothing. */
  comingSoon?: boolean;
};

export const TOP_TABS: Tab[] = [
  {
    "id": "base",
    "label": "Watchlist and details",
    "iconName": "rr-base"
  },
  {
    "id": "alerts",
    "label": "Alerts",
    "iconName": "rr-alerts"
  },
  {
    "id": "object_tree",
    "label": "Object tree and data window",
    "iconName": "rr-object_tree"
  },
  {
    // AI assistant panel: planned, not in this build.
    "id": "assistant-button",
    "label": "AI Copilot",
    "iconName": "rr-assistant-button",
    "comingSoon": true
  },
  {
    // Stock screener: opens as a right split-view panel (App.tsx toggles it
    // instead of making it the active rail tab).
    "id": "screener-dialog-button",
    "label": "Screeners",
    "iconName": "rr-screener-dialog-button"
  },
  {
    "id": "pine-screener-button",
    "label": "Pine Screener",
    "iconName": "rr-pine-screener-button",
    "comingSoon": true
  },
  {
    // Script editor button — runs oakscriptjs (App.tsx intercepts this id to
    // toggle the bottom editor drawer instead of a rail panel).
    "id": "pine-dialog-button",
    "label": "Pine Editor",
    "iconName": "rr-pine-dialog-button"
  },
  {
    "id": "calendar-dialog-button",
    "label": "Calendars",
    "iconName": "rr-calendar-dialog-button"
  },
  {
    "id": "news-flow-button",
    "label": "News Flow",
    "iconName": "rr-news-flow-button",
    "comingSoon": true
  },
  {
    "id": "portfolio-button",
    "label": "Portfolio",
    "iconName": "rr-portfolio-button",
    "comingSoon": true
  },
  {
    "id": "yield-curves-button",
    "label": "Yield Curves",
    "iconName": "rr-yield-curves-button"
  },
  {
    "id": "options-button",
    "label": "Options",
    "iconName": "rr-options-button",
    "comingSoon": true
  },
  {
    "id": "macro-maps-builder-dialog-button",
    "label": "Macro Maps",
    "iconName": "rr-macro-maps-builder-dialog-button"
  },
  {
    // Discussion communities per ticker and per theme (deploy/community).
    "id": "community",
    "label": "Community",
    "iconName": "rr-community"
  },
  {
    "id": "notifications-button",
    "label": "Notifications",
    "iconName": "rr-notifications-button",
    "comingSoon": true
  },
  {
    "id": "union-chats-button",
    "label": "Chats",
    "iconName": "rr-union_chats",
    "comingSoon": true
  },
  {
    // Trade journal: toggles its tab in the footer panel (App.tsx intercepts
    // this id instead of making it the active rail tab).
    "id": "trade-journal-button",
    "label": "Trade journal",
    "iconName": "rr-trade-journal"
  },
  {
    // Opens the products menu (RightRailTabs): a star pins a button to the rail.
    "id": "products-button",
    "label": "Products",
    "iconName": "rr-products"
  },
  {
    "id": "help-button",
    "label": "Help",
    "iconName": "rr-help-button",
    "comingSoon": true
  }
];

/** The Products menu: its sections and the rail buttons they list, starred (shown on the rail) or not. */
export const PRODUCT_MENU: { title: string; ids: string[] }[] = [
  {
    title: "Products",
    ids: [
      "screener-dialog-button",
      "pine-screener-button",
      "calendar-dialog-button",
      "news-flow-button",
      "portfolio-button",
      "yield-curves-button",
      "options-button",
      "macro-maps-builder-dialog-button",
    ],
  },
  { title: "Social", ids: ["community", "notifications-button", "union-chats-button"] },
];

export const INITIAL_RIGHT_RAIL_ACTIVE = "base";
